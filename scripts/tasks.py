#!/usr/bin/env python3

"""
=============================================================================
DREAMLINER TASK DOWNLOAD SCRIPT (Python + Threading Worker)
=============================================================================

Downloads tasks from a dataset using Dreamliner External API.

Can run in two modes:
1. Standalone: Direct execution with threading (default)
2. Worker: Managed by tasks.sh orchestrator for multi-process parallelism

For most users, use tasks.sh which provides optimal multi-process parallelism.

USAGE:
  ./tasks.py --dataset <slug_or_id> [--output <folder>] [options]

REQUIRED:
  --dataset, -d     Dataset slug (e.g., "my-dataset") or UUID

OPTIONAL (commonly used):
  --output, -o      Output folder (default: grader/tasks)
  --parallel, -p N  Number of parallel downloads (default: 24, min: 2, max: 60)

OPTIONAL:
  --api-key, -k     API key (or set LAB_API_KEY env var)
  --tasks, -t       Comma-separated list of task IDs to download
  --overwrite       Re-download tasks even if they exist in output
  --exclude-on-hold Exclude tasks with "on_hold" status
  --exclude-unresolved-conversations  Exclude tasks with unresolved conversations
  --verbose, -v     Show debug output
  --help, -h        Show this help

Note: Resume is automatic - interrupted tasks are recovered automatically

ENVIRONMENT:
  LAB_API_KEY       API key for authentication

EXAMPLES:
  # Download entire dataset (default: 24 threads)
  ./tasks.py -d my-dataset --api-key sk_abc123
  
  # Download with custom parallelism (min: 2, max: 60)
  ./tasks.py -d my-dataset -p 60 --api-key sk_abc123
  
  # Re-download all tasks (ignore existing)
  ./tasks.py -d my-dataset --overwrite --api-key sk_abc123
  
  # Resume interrupted download (auto-detected)
  ./tasks.py -d my-dataset --api-key sk_abc123

OUTPUT STRUCTURE:
  grader/tasks/               # Final output (only task folders)
  ├── task-uuid-1/
  ├── task-uuid-2/
  └── ...

  .cache/tasks/               # Internal state (per dataset UUID, in root dir)
  └── <dataset-uuid>/         # Stable UUID, not slug
      ├── metadata.json
      ├── all.jsonl           # All tasks (standalone mode)
      ├── all.0.jsonl         # Worker 0's tasks (multi-process mode)
      ├── all.1.jsonl         # Worker 1's tasks (multi-process mode)
      ├── success.jsonl       # Shared append-only log
      ├── failures.jsonl      # Shared append-only log
      ├── .downloads/
      ├── pending/00-ff/      # Unclaimed tasks (atomic coordination)
      ├── in_progress/00-ff/  # Currently downloading (atomic moves)
      └── completed/00-ff/    # Successfully completed (for counting)

=============================================================================
"""

import argparse
import os
import sys
import json
import re
import time
import shutil
import zipfile
import threading
from pathlib import Path
from typing import Optional, Dict, List, Tuple
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime
import subprocess

try:
    import requests
except ImportError:
    print("Error: 'requests' library not found. Install it with: pip install requests")
    sys.exit(1)

# --- Configuration ---
API_URL = os.environ.get("DREAMLINER_API_URL", "https://api.dreamliner.scaler.com")
API_KEY = os.environ.get("LAB_API_KEY", "")
DEFAULT_OUTPUT_DIR = "grader/tasks"
PAGE_SIZE = 250
MAX_RETRIES = 3
RETRY_DELAY = 2  # seconds

# --- Colors for terminal output ---
class Colors:
    RED = '\033[0;31m'
    GREEN = '\033[0;32m'
    YELLOW = '\033[1;33m'
    BLUE = '\033[0;34m'
    CYAN = '\033[0;36m'
    NC = '\033[0m'  # No Color
    BOLD = '\033[1m'

# --- Thread-safe printing ---
print_lock = threading.Lock()

def print_colored(message: str, color: str = "", end: str = "\n"):
    """Thread-safe colored printing"""
    with print_lock:
        print(f"{color}{message}{Colors.NC}", end=end, flush=True)

def print_error(message: str):
    print_colored(f"✗ {message}", Colors.RED)

def print_success(message: str):
    print_colored(f"✓ {message}", Colors.GREEN)

def print_warning(message: str):
    print_colored(f"⚠ {message}", Colors.YELLOW)

def print_info(message: str):
    print_colored(f"ℹ {message}", Colors.BLUE)

def print_verbose(message: str, verbose: bool):
    if verbose:
        print_colored(f"[DEBUG] {message}", Colors.CYAN)

# --- Utility Functions ---
def get_cpu_count() -> int:
    """Get the number of CPU cores"""
    return os.cpu_count() or 4

def calculate_default_concurrency(task_count: int) -> int:
    """Calculate default parallel downloads
    
    For I/O-bound network requests, threading works well up to ~60 concurrent requests.
    Beyond that, async/await would be more efficient, but threading is simpler.
    """
    # Fixed default: 24 concurrent downloads (good balance)
    default_concurrency = 24
    min_concurrency = 2
    
    # Cap at task count if fewer tasks
    if task_count < default_concurrency:
        return max(min_concurrency, task_count)
    
    return default_concurrency

def get_shard(task_id: str) -> str:
    """Get shard directory (first 2 chars of UUID)"""
    return task_id[:2]

def is_valid_uuid(task_id: str) -> bool:
    """Validate UUID format"""
    uuid_pattern = r'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    return bool(re.match(uuid_pattern, task_id.lower()))

def calculate_data_size(directory: Path) -> str:
    """Calculate directory size in human-readable format"""
    if not directory.exists() or not any(directory.iterdir()):
        return "0 KB"
    
    try:
        # Use du command for accurate size (works on Unix systems)
        result = subprocess.run(
            ['du', '-sk', str(directory)],
            capture_output=True,
            text=True,
            check=True
        )
        kb = int(result.stdout.split()[0])
        
        # Convert to human-readable
        if kb >= 1024 * 1024:
            return f"{kb / (1024 * 1024):.2f} GB"
        elif kb >= 1024:
            return f"{kb / 1024:.2f} MB"
        else:
            return f"{kb} KB"
    except:
        return "Unknown"

# --- API Functions ---
class APIClient:
    def __init__(self, api_url: str, api_key: str, verbose: bool = False):
        self.api_url = api_url
        self.api_key = api_key
        self.verbose = verbose
        self.session = requests.Session()
        self.session.headers.update({
            'X-API-Key': api_key,
            'Content-Type': 'application/json'
        })
    
    def call(self, endpoint: str, context: str = "generic") -> Tuple[bool, Optional[Dict], Optional[Dict], int]:
        """
        Make API call with retry logic for 5xx errors
        Returns: (success: bool, data: dict, error_dict: dict, http_code: int)
        error_dict contains: {'code': str, 'message': str}
        """
        url = f"{self.api_url}{endpoint}"
        
        for attempt in range(MAX_RETRIES + 1):
            if attempt > 0:
                delay = RETRY_DELAY * (2 ** (attempt - 1))
                print_verbose(f"Retrying API call (attempt {attempt + 1}/{MAX_RETRIES + 1}) after {delay}s...", self.verbose)
                time.sleep(delay)
            
            print_verbose(f"API: GET {url} (attempt {attempt + 1}/{MAX_RETRIES + 1})", self.verbose)
            
            try:
                response = self.session.get(url, timeout=30)
                http_code = response.status_code
                
                # Retry on 5xx errors
                if 500 <= http_code < 600 and attempt < MAX_RETRIES:
                    print_verbose(f"Server error (HTTP {http_code}), will retry...", self.verbose)
                    continue
                
                # Success
                if http_code == 200:
                    return True, response.json(), None, http_code
                
                # Client errors - parse error message
                try:
                    error_data = response.json()
                    error_code = error_data.get('error_code', str(http_code))
                    error_msg = error_data.get('message', f'HTTP {http_code}')
                except:
                    error_code = str(http_code)
                    error_msg = f'HTTP {http_code}'
                
                return False, None, {'code': error_code, 'message': error_msg}, http_code
                
            except requests.exceptions.Timeout:
                if attempt < MAX_RETRIES:
                    continue
                return False, None, {'code': 'TIMEOUT', 'message': 'Request timeout'}, 0
            except requests.exceptions.ConnectionError:
                if attempt < MAX_RETRIES:
                    continue
                return False, None, {'code': 'CONNECTION_ERROR', 'message': f'Cannot connect to {self.api_url}'}, 0
            except Exception as e:
                if attempt < MAX_RETRIES:
                    continue
                return False, None, {'code': 'UNKNOWN_ERROR', 'message': str(e)}, 0
        
        return False, None, {'code': 'MAX_RETRIES', 'message': f'Failed after {MAX_RETRIES + 1} attempts'}, http_code

# --- Cache Management ---
class CacheManager:
    def __init__(self, dataset_id: str, output_dir: Path, verbose: bool = False, worker_id: Optional[int] = None, dataset_slug: Optional[str] = None):
        self.dataset_id = dataset_id
        self.dataset_slug = dataset_slug
        self.output_dir = output_dir
        self.verbose = verbose
        self.worker_id = worker_id
        
        # Cache structure (in root directory, parent of scripts/)
        script_dir = Path(__file__).parent.resolve()
        root_dir = script_dir.parent  # Go up from scripts/ to root
        self.cache_base = root_dir / ".cache" / "tasks"
        self.cache_dir = self.cache_base / dataset_id
        
        # Worker-specific all.jsonl file (or shared if no worker_id)
        if worker_id is not None:
            self.all_tasks_file = self.cache_dir / f"all.{worker_id}.jsonl"
        else:
            self.all_tasks_file = self.cache_dir / "all.jsonl"
        
        self.metadata_file = self.cache_dir / "metadata.json"
        self.success_file = self.cache_dir / "success.jsonl"
        self.failures_file = self.cache_dir / "failures.jsonl"
        self.downloads_dir = self.cache_dir / ".downloads"
        self.pending_dir = self.cache_dir / "pending"
        self.in_progress_dir = self.cache_dir / "in_progress"
        self.completed_dir = self.cache_dir / "completed"  # Track completed tasks
        
        # Thread-safe locks
        self.success_lock = threading.Lock()
        self.failure_lock = threading.Lock()
    
    def init_cache(self, force_fresh: bool = False, resume: bool = False):
        """Initialize cache directories"""
        if force_fresh and not resume:
            print_verbose(f"Starting fresh download, cleaning cache: {self.cache_dir}", self.verbose)
            if self.cache_dir.exists():
                shutil.rmtree(self.cache_dir)
        
        # Create cache structure
        self.cache_dir.mkdir(parents=True, exist_ok=True)
        print_info(f"Cache directory: {Colors.BOLD}{self.cache_dir}{Colors.NC}")
        
        if not resume:
            self.downloads_dir.mkdir(exist_ok=True)
            self.in_progress_dir.mkdir(exist_ok=True)
            self.completed_dir.mkdir(exist_ok=True)
            
            # Create pending and completed shards (00-ff)
            for i in range(256):
                shard = f"{i:02x}"
                (self.pending_dir / shard).mkdir(parents=True, exist_ok=True)
                (self.completed_dir / shard).mkdir(parents=True, exist_ok=True)
        else:
            # Resume mode: move orphaned in_progress tasks back to pending
            # These are from previous interrupted runs (dead PIDs)
            self.recover_orphaned_tasks()
    
    def check_resume(self) -> Tuple[bool, int, int, int]:
        """Check if resume is possible, return (can_resume, pending, in_progress, completed)"""
        if not self.metadata_file.exists() or not self.pending_dir.exists():
            return False, 0, 0, 0
        
        try:
            with open(self.metadata_file) as f:
                metadata = json.load(f)
            
            if metadata.get('dataset_id') != self.dataset_id:
                return False, 0, 0, 0
            
            pending = self.count_pending()
            in_progress = self.count_in_progress()
            completed = self.count_successes()
            
            remaining = pending + in_progress
            if remaining > 0:
                return True, pending, in_progress, completed
            
            return False, 0, 0, 0
        except:
            return False, 0, 0, 0
    
    def count_pending(self) -> int:
        """Count pending tasks"""
        if not self.pending_dir.exists():
            return 0
        count = 0
        for shard_dir in self.pending_dir.iterdir():
            if shard_dir.is_dir():
                count += len(list(shard_dir.iterdir()))
        return count
    
    def count_in_progress(self) -> int:
        """Count in-progress tasks"""
        if not self.in_progress_dir.exists():
            return 0
        count = 0
        for shard_dir in self.in_progress_dir.iterdir():
            if shard_dir.is_dir():
                count += len(list(shard_dir.iterdir()))
        return count
    
    def count_completed(self) -> int:
        """Count completed tasks by counting files in completed/ directory"""
        if not self.completed_dir.exists():
            return 0
        count = 0
        for shard_dir in self.completed_dir.iterdir():
            if shard_dir.is_dir():
                count += len(list(shard_dir.iterdir()))
        return count
    
    def recover_orphaned_tasks(self):
        """Move orphaned in_progress tasks back to pending on resume
        
        When a script is interrupted (Ctrl+C), tasks in in_progress/ are orphaned
        because the worker threads/processes are dead. This method moves them back
        to pending/ so they can be retried.
        """
        if not self.in_progress_dir.exists():
            return
        
        recovered = 0
        for shard_dir in self.in_progress_dir.iterdir():
            if not shard_dir.is_dir():
                continue
            
            shard = shard_dir.name
            for in_progress_file in shard_dir.iterdir():
                # Extract task ID from filename: "task_id.pid-12345-67890"
                filename = in_progress_file.name
                task_id = filename.split('.pid-')[0] if '.pid-' in filename else filename
                
                # Move back to pending
                pending_file = self.pending_dir / shard / task_id
                try:
                    in_progress_file.rename(pending_file)
                    recovered += 1
                    print_verbose(f"Recovered orphaned task: {task_id}", self.verbose)
                except Exception as e:
                    print_verbose(f"Failed to recover task {task_id}: {e}", self.verbose)
        
        if recovered > 0:
            print_info(f"Recovered {recovered} orphaned tasks from previous run")
    
    def count_successes(self) -> int:
        """Count successful downloads using completed/ directory"""
        return self.count_completed()
    
    def count_failures(self) -> int:
        """Count failed downloads from failures.jsonl"""
        if not self.failures_file.exists():
            return 0
        try:
            with open(self.failures_file) as f:
                return sum(1 for _ in f)
        except:
            return 0
    
    def log_success(self, task_id: str):
        """Log successful download"""
        with self.success_lock:
            with open(self.success_file, 'a') as f:
                json.dump({
                    'task_id': task_id,
                    'timestamp': datetime.utcnow().isoformat() + 'Z'
                }, f)
                f.write('\n')
    
    def log_failure(self, task_id: str, error_code: str, error_msg: str, 
                   download_url: str = "", http_code: str = ""):
        """Log failed download"""
        with self.failure_lock:
            entry = {
                'task_id': task_id,
                'error_code': error_code,
                'error_message': error_msg,
                'timestamp': datetime.utcnow().isoformat() + 'Z'
            }
            if download_url:
                entry['download_url'] = download_url
            if http_code:
                entry['http_code'] = http_code
            
            with open(self.failures_file, 'a') as f:
                json.dump(entry, f)
                f.write('\n')
    
    def is_task_successful(self, task_id: str) -> bool:
        """Check if task is in success log"""
        if not self.success_file.exists():
            return False
        try:
            with open(self.success_file) as f:
                for line in f:
                    try:
                        entry = json.loads(line.strip())
                        if entry.get('task_id') == task_id:
                            return True
                    except json.JSONDecodeError:
                        continue
            return False
        except:
            return False

# --- Task Download ---
class TaskDownloader:
    def __init__(self, api_client: APIClient, cache: CacheManager, 
                 output_dir: Path, overwrite: bool = False, verbose: bool = False):
        self.api = api_client
        self.cache = cache
        self.output_dir = output_dir
        self.overwrite = overwrite
        self.verbose = verbose
        
        # Thread-safe progress tracking
        self.progress_lock = threading.Lock()
        self.completed = 0
        self.failed = 0
    
    def claim_task(self, task_id: str) -> bool:
        """Atomically claim a task for download"""
        shard = get_shard(task_id)
        pending_file = self.cache.pending_dir / shard / task_id
        in_progress_file = self.cache.in_progress_dir / shard / f"{task_id}.pid-{os.getpid()}-{threading.get_ident()}"
        
        # Check if task already exists in output and is successful
        if not self.overwrite:
            task_dir = self.output_dir / task_id
            if task_dir.exists() and any(task_dir.iterdir()):
                if self.cache.is_task_successful(task_id):
                    # Already completed successfully
                    if pending_file.exists():
                        pending_file.unlink()
                    print_verbose(f"Task {task_id} verified in success log, skipping", self.verbose)
                    return False
                else:
                    # Folder exists but not successful - remove and re-download
                    print_verbose(f"Task {task_id} folder exists but not in success log, removing and re-downloading", self.verbose)
                    shutil.rmtree(task_dir, ignore_errors=True)
        
        # Create in_progress shard on-demand
        (self.cache.in_progress_dir / shard).mkdir(parents=True, exist_ok=True)
        
        # Atomic claim: move from pending to in_progress
        try:
            if pending_file.exists():
                pending_file.rename(in_progress_file)
                print_verbose(f"Thread {threading.get_ident()} claimed task: {task_id}", self.verbose)
                return True
            return False
        except:
            return False
    
    def complete_task(self, task_id: str, success: bool):
        """Mark task as complete or move back to pending"""
        shard = get_shard(task_id)
        in_progress_file = self.cache.in_progress_dir / shard / f"{task_id}.pid-{os.getpid()}-{threading.get_ident()}"
        
        if success:
            # Move to completed directory for counting
            completed_file = self.cache.completed_dir / shard / task_id
            if in_progress_file.exists():
                try:
                    in_progress_file.rename(completed_file)
                    print_verbose(f"Task completed: {task_id}", self.verbose)
                except Exception as e:
                    # If move fails, just unlink (backward compat)
                    in_progress_file.unlink()
                    print_verbose(f"Task completed (fallback unlink): {task_id}", self.verbose)
        else:
            # Move back to pending for retry
            pending_file = self.cache.pending_dir / shard / task_id
            if in_progress_file.exists():
                try:
                    in_progress_file.rename(pending_file)
                    print_verbose(f"Task failed, moved back to pending: {task_id}", self.verbose)
                except:
                    pass
    
    def download_task(self, task_id: str) -> Tuple[str, str, str, str, str, str]:
        """
        Download a single task
        Returns: (status, task_id, error_code, error_msg, download_url, http_code)
        """
        task_dir = self.output_dir / task_id
        
        # Try to claim the task
        if not self.claim_task(task_id):
            # Check if it's because task already exists
            if task_dir.exists() and any(task_dir.iterdir()):
                return ("SKIPPED", task_id, "", "", "", "")
            # Task was claimed by another worker (race condition) - not a failure
            return ("SKIPPED", task_id, "", "", "", "")
        
        # Call API to get download URL
        success, data, error_dict, http_code = self.api.call(
            f"/v1/external/tasks/{task_id}/download", 
            "task_download"
        )
        
        if not success:
            self.complete_task(task_id, False)
            error_code = error_dict.get('code', 'API_ERROR') if error_dict else 'API_ERROR'
            error_msg = error_dict.get('message', 'API request failed') if error_dict else 'API request failed'
            return ("FAILED", task_id, error_code, error_msg, "", str(http_code))
        
        # Extract download URL
        download_url = data.get('data', {}).get('download_url', '')
        if not download_url:
            self.complete_task(task_id, False)
            return ("FAILED", task_id, "NO_DOWNLOAD_URL", "API response missing download URL", "", "200")
        
        # Download the zip file
        zip_file = self.cache.downloads_dir / f"{task_id}.zip"
        try:
            response = requests.get(download_url, stream=True, timeout=300)
            response.raise_for_status()
            
            with open(zip_file, 'wb') as f:
                for chunk in response.iter_content(chunk_size=8192):
                    f.write(chunk)
        except Exception as e:
            self.complete_task(task_id, False)
            if zip_file.exists():
                zip_file.unlink()
            return ("FAILED", task_id, "DOWNLOAD_FAILED", f"Failed to download: {str(e)}", download_url, "200")
        
        # Verify it's a valid zip file
        if not zipfile.is_zipfile(zip_file):
            self.complete_task(task_id, False)
            zip_file.unlink()
            return ("FAILED", task_id, "INVALID_ARCHIVE", "Downloaded file is not a valid zip archive", download_url, "200")
        
        # Extract the zip file
        task_dir.mkdir(parents=True, exist_ok=True)
        try:
            with zipfile.ZipFile(zip_file, 'r') as zip_ref:
                zip_ref.extractall(task_dir)
        except Exception as e:
            self.complete_task(task_id, False)
            if zip_file.exists():
                zip_file.unlink()
            shutil.rmtree(task_dir, ignore_errors=True)
            return ("FAILED", task_id, "EXTRACTION_FAILED", f"Failed to extract: {str(e)}", download_url, "200")
        
        # Success!
        if zip_file.exists():
            zip_file.unlink()
        self.complete_task(task_id, True)
        self.cache.log_success(task_id)
        
        with self.progress_lock:
            self.completed += 1
        
        return ("SUCCESS", task_id, "", "", "", "")
    
    def process_result(self, result: Tuple[str, str, str, str, str, str]):
        """Process download result"""
        status, task_id, error_code, error_msg, download_url, http_code = result
        
        if status == "FAILED":
            self.cache.log_failure(task_id, error_code, error_msg, download_url, http_code)
            with self.progress_lock:
                self.failed += 1

# --- Main Functions ---
def fetch_all_tasks(api_client: APIClient, dataset_id: str, cache: CacheManager,
                   task_ids: Optional[List[str]] = None, 
                   exclude_on_hold: bool = False,
                   exclude_unresolved_conversations: bool = False,
                   verbose: bool = False) -> int:
    """Fetch all tasks from API and save to cache"""
    
    if task_ids:
        print_info(f"Fetching {len(task_ids)} specific tasks...")
        
        # Write tasks directly to all.jsonl
        with open(cache.all_tasks_file, 'w') as f:
            for task_id in task_ids:
                f.write(json.dumps({'id': task_id}) + '\n')
        
        return len(task_ids)
    
    print_info("Fetching all tasks from API...")
    
    page = 1
    total_fetched = 0
    total_items = None
    temp_file = cache.all_tasks_file.with_suffix('.jsonl.tmp')
    seen_task_ids = set()  # Track duplicates
    
    with open(temp_file, 'w') as f:
        while True:
            # Build query parameters (API uses 'page' not 'offset')
            params = f"limit={PAGE_SIZE}&page={page}"
            if exclude_on_hold:
                params += "&exclude_on_hold=true"
            if exclude_unresolved_conversations:
                params += "&exclude_unresolved_conversations=true"
            
            print_verbose(f"Fetching page {page} with params: {params}", verbose)
            
            success, data, error_dict, http_code = api_client.call(
                f"/v1/external/datasets/{dataset_id}/tasks?{params}",
                "dataset_list"
            )
            
            if not success:
                error_msg = error_dict.get('message', 'Unknown error') if error_dict else 'Unknown error'
                print_error(f"Failed to fetch tasks: {error_msg}")
                return 0
            
            # API response structure:
            # {
            #   "success": true,
            #   "message": "...",
            #   "data": {
            #     "dataset_id": "...",
            #     "dataset_name": "...",
            #     "tasks": [array of task objects],
            #     "pagination": {
            #       "page": 1,
            #       "limit": 250,
            #       "total_items": 1801,
            #       "total_pages": 8
            #     }
            #   }
            # }
            
            # Extract tasks and pagination from the nested structure
            data_obj = data.get('data', {})
            tasks = data_obj.get('tasks', [])
            pagination = data_obj.get('pagination', {})
            
            # Get total items from pagination (first page)
            if total_items is None:
                total_items = pagination.get('total_items', 0)
                total_pages = pagination.get('total_pages', 1)
                print_verbose(f"Dataset has {total_items} total tasks across {total_pages} pages", verbose)
            
            # Debug: Show API response structure on first fetch
            if verbose and page == 1:
                print_verbose(f"API response structure:", verbose)
                print_verbose(f"  Top-level keys: {list(data.keys())}", verbose)
                print_verbose(f"  Data keys: {list(data_obj.keys())}", verbose)
                print_verbose(f"  Pagination: {pagination}", verbose)
                print_verbose(f"  Tasks in this page: {len(tasks)}", verbose)
                if tasks:
                    print_verbose(f"  First task keys: {list(tasks[0].keys())}", verbose)
                    print_verbose(f"  First task ID: {tasks[0].get('id')}", verbose)
            
            # Show task IDs in verbose mode
            if verbose:
                print_verbose(f"Page {page} task IDs:", verbose)
                for i, task in enumerate(tasks[:5]):  # Show first 5
                    if isinstance(task, dict):
                        print_verbose(f"  [{i+1}] {task.get('id')}", verbose)
                if len(tasks) > 5:
                    print_verbose(f"  ... and {len(tasks) - 5} more tasks", verbose)
            
            if not tasks:
                print_verbose(f"No tasks returned on page {page}, stopping", verbose)
                break
            
            # Write tasks as JSONL
            # Tasks are ExternalTaskOut objects with 'id' field (UUID)
            duplicates = 0
            duplicate_ids = []
            for task in tasks:
                if not isinstance(task, dict):
                    print_warning(f"Unexpected task format: {type(task)}, skipping")
                    continue
                
                task_id = task.get('id')
                if not task_id:
                    print_warning(f"Task missing 'id' field, skipping")
                    continue
                
                # Convert UUID to string
                task_id_str = str(task_id)
                
                # Check for duplicates
                if task_id_str in seen_task_ids:
                    duplicates += 1
                    duplicate_ids.append(task_id_str)
                    print_verbose(f"Duplicate task ID: {task_id_str} (page {page})", verbose)
                    continue
                
                seen_task_ids.add(task_id_str)
                f.write(json.dumps({'id': task_id_str}) + '\n')
            
            if duplicates > 0:
                print_warning(f"Found {duplicates} duplicate tasks on page {page}")
                # Show first 5 duplicate IDs for debugging
                print_warning(f"  Sample duplicate IDs: {', '.join(duplicate_ids[:5])}")
                if len(duplicate_ids) > 5:
                    print_warning(f"  ... and {len(duplicate_ids) - 5} more duplicates")
            
            total_fetched += len(tasks) - duplicates
            print_info(f"Fetched {total_fetched} tasks...")
            
            # Check pagination to see if we're done
            current_page = pagination.get('page', page)
            total_pages = pagination.get('total_pages', 1)
            
            if current_page >= total_pages:
                print_verbose(f"Reached last page ({current_page}/{total_pages})", verbose)
                break
            
            # Safety check: if we got fewer tasks than PAGE_SIZE, we're probably done
            if len(tasks) < PAGE_SIZE:
                print_verbose(f"Got {len(tasks)} tasks (less than {PAGE_SIZE}), assuming last page", verbose)
                break
            
            page += 1
    
    # Atomic move
    temp_file.rename(cache.all_tasks_file)
    
    print_success(f"✓ Fetched {total_fetched} tasks")
    return total_fetched

def populate_pending_tasks(cache: CacheManager, verbose: bool = False) -> bool:
    """Populate pending directory from all.jsonl"""
    print_info("Populating pending tasks...")
    
    if not cache.all_tasks_file.exists():
        print_error("Tasks file not found")
        return False
    
    # Count total tasks
    with open(cache.all_tasks_file) as f:
        total_tasks = sum(1 for _ in f)
    
    if total_tasks == 0:
        print_error("No tasks found")
        return False
    
    print_verbose(f"Populating {total_tasks} pending tasks across shards...", verbose)
    
    # Read and validate tasks
    processed = 0
    errors = []
    
    with open(cache.all_tasks_file) as f:
        for line_num, line in enumerate(f, 1):
            try:
                task_data = json.loads(line)
                task_id = task_data.get('id')
                
                if not task_id:
                    errors.append(f"Line {line_num}: Missing task ID")
                    continue
                
                # Validate UUID format
                if not is_valid_uuid(task_id):
                    errors.append(f"Line {line_num}: Invalid UUID format: {task_id}")
                    continue
                
                # Create pending marker
                shard = get_shard(task_id)
                pending_file = cache.pending_dir / shard / task_id
                pending_file.touch()
                
                processed += 1
                
                if processed % 500 == 0:
                    print_info(f"Validated {processed}/{total_tasks} tasks...")
            
            except json.JSONDecodeError:
                errors.append(f"Line {line_num}: Invalid JSON")
                continue
    
    if errors:
        print_error(f"Found {len(errors)} validation errors (showing first 10):")
        for error in errors[:10]:
            print_error(f"  {error}")
        if len(errors) > 10:
            print_error(f"  ... and {len(errors) - 10} more errors")
        return False
    
    # Create metadata
    metadata = {
        'dataset_id': cache.dataset_id,
        'dataset_slug': cache.dataset_slug,
        'total_tasks': total_tasks,
        'started_at': datetime.utcnow().isoformat() + 'Z',
        'output_dir': str(cache.output_dir)
    }
    
    with open(cache.metadata_file, 'w') as f:
        json.dump(metadata, f, indent=2)
    
    print_success(f"✓ Successfully populated {processed} pending tasks")
    return True

def print_enhanced_header(dataset: str, task_count: int, concurrency: int, 
                         worker_id: Optional[int] = None, total_workers: Optional[int] = None):
    """Print enhanced download header"""
    print()
    print_colored("╔═══════════════════════════════════════════════════════════════════╗", Colors.CYAN)
    if worker_id is not None and total_workers is not None:
        # Dynamically center the worker header
        text = f"DREAMLINER TASK DOWNLOADER (Worker {worker_id}/{total_workers})"
        total_width = 69
        text_len = len(text)
        padding = total_width - text_len - 2  # -2 for the two ║ chars
        left_pad = padding // 2
        right_pad = padding - left_pad
        header_line = f"║{' ' * left_pad}{text}{' ' * right_pad}║"
        print_colored(header_line, Colors.CYAN)
    else:
        print_colored("║                   DREAMLINER TASK DOWNLOADER                      ║", Colors.CYAN)
    print_colored("╚═══════════════════════════════════════════════════════════════════╝", Colors.CYAN)
    print()
    print(f"  {Colors.BOLD}Dataset:{Colors.NC}     {dataset}")
    if worker_id is not None:
        print(f"  {Colors.BOLD}Worker:{Colors.NC}      {worker_id}/{total_workers}")
    print(f"  {Colors.BOLD}Tasks:{Colors.NC}       {task_count}")
    print(f"  {Colors.BOLD}Threads:{Colors.NC}     {concurrency}")
    print()
    print_colored("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━", Colors.CYAN)
    print()

def print_summary(total: int, successful: int, failed: int, elapsed_time: float, 
                 data_size: str, cache: CacheManager, output_dir: Path):
    """Print download summary"""
    print()
    print_colored("╔═══════════════════════════════════════════════════════════════════╗", Colors.CYAN)
    print_colored("║                      DOWNLOAD COMPLETE                            ║", Colors.CYAN)
    print_colored("╚═══════════════════════════════════════════════════════════════════╝", Colors.CYAN)
    print()
    
    # Calculate stats
    percentage = (successful * 100 // total) if total > 0 else 0
    rate = successful / elapsed_time if elapsed_time > 0 else 0
    
    print(f"  {Colors.GREEN}✓ Successful:{Colors.NC}  {successful}/{total} ({percentage}%)")
    print(f"  {Colors.RED}✗ Failed:{Colors.NC}      {failed}")
    print(f"  {Colors.BLUE}⏱ Duration:{Colors.NC}    {elapsed_time:.1f}s")
    print(f"  {Colors.YELLOW}⚡ Rate:{Colors.NC}        {rate:.1f} tasks/s")
    print(f"  {Colors.CYAN}📦 Downloaded:{Colors.NC}  {data_size}")
    print(f"  {Colors.CYAN}📍 Location:{Colors.NC}    {Colors.BOLD}{output_dir}{Colors.NC}")
    print()
    
    # Show failed tasks if any
    if failed > 0 and cache.failures_file.exists():
        print_colored("━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━", Colors.CYAN)
        print()
        print_colored(f"📋 Failed Tasks ({failed}):", Colors.RED)
        print()
        
        with open(cache.failures_file) as f:
            for i, line in enumerate(f):
                if i >= 10:  # Show only first 10
                    print(f"   ... and {failed - 10} more")
                    break
                
                try:
                    failure = json.loads(line)
                    task_id = failure['task_id']
                    error_code = failure.get('error_code', 'UNKNOWN')
                    error_msg = failure.get('error_message', 'Unknown error')
                    
                    print(f"   • {Colors.YELLOW}{task_id}{Colors.NC} [{Colors.RED}{error_code}{Colors.NC}]: {error_msg}")
                except:
                    pass
        
        print()
        print_colored("💡 What to do:", Colors.BLUE)
        print("   • Review error details in failures.jsonl")
        print("   • Re-run the script to automatically retry failed tasks")
        print()
        print_colored("📧 Support:", Colors.CYAN)
        print(f"      → Error details saved: {Colors.BOLD}{cache.failures_file}{Colors.NC}")
        print("      → Share this file with Scaler team for faster resolution")
        print()

def main():
    parser = argparse.ArgumentParser(
        description='Download tasks from Dreamliner dataset (Python + Threading)',
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog="""
Examples:
  # Download entire dataset (default: 24 threads)
  ./tasks.py -d my-dataset --api-key sk_abc123
  
  # Download with custom parallelism (min: 2, max: 60)
  ./tasks.py -d my-dataset -p 60 --api-key sk_abc123
  
  # Re-download all tasks
  ./tasks.py -d my-dataset --overwrite --api-key sk_abc123
  
  # Resume interrupted download
  ./tasks.py -d my-dataset --api-key sk_abc123
"""
    )
    
    # Required arguments
    parser.add_argument('-d', '--dataset', required=True,
                       help='Dataset slug or UUID')
    
    # Optional arguments
    parser.add_argument('-o', '--output', default=DEFAULT_OUTPUT_DIR,
                       help=f'Output directory (default: {DEFAULT_OUTPUT_DIR})')
    parser.add_argument('-k', '--api-key', default=API_KEY,
                       help='API key (or set LAB_API_KEY env var)')
    parser.add_argument('-p', '--parallel', type=int, default=None,
                       help='Number of parallel downloads (default: 24, min: 2, max: 60)')
    parser.add_argument('-t', '--tasks',
                       help='Comma-separated task IDs to download')
    parser.add_argument('--overwrite', action='store_true',
                       help='Re-download tasks even if they exist')
    parser.add_argument('--exclude-on-hold', action='store_true',
                       help='Exclude tasks with "on_hold" status')
    parser.add_argument('--exclude-unresolved-conversations', action='store_true',
                       help='Exclude tasks with unresolved (OPEN) conversations')
    parser.add_argument('--worker-id', type=int, default=None,
                       help='Worker ID for multi-process mode (managed by tasks.sh)')
    parser.add_argument('--total-workers', type=int, default=None,
                       help='Total number of workers (managed by tasks.sh)')
    parser.add_argument('-q', '--quiet', action='store_true',
                       help='Suppress all output (for orchestrated workers)')
    parser.add_argument('-v', '--verbose', action='store_true',
                       help='Show debug output')
    
    args = parser.parse_args()
    
    # Validate API key
    if not args.api_key:
        print_error("API key required. Set LAB_API_KEY env var or use --api-key")
        sys.exit(1)
    
    # Parse task IDs if provided
    task_ids = None
    if args.tasks:
        task_ids = [t.strip() for t in args.tasks.split(',')]
        print_verbose(f"Specific tasks requested: {len(task_ids)}", args.verbose)
    
    # Initialize components
    output_dir = Path(args.output).resolve()
    api_client = APIClient(API_URL, args.api_key, args.verbose)
    
    # Resolve dataset slug to UUID via API
    dataset_slug_or_id = args.dataset
    dataset_uuid = None
    
    # Check if we can get UUID from existing cache metadata (avoids redundant API calls)
    script_dir = Path(__file__).parent.resolve()
    root_dir = script_dir.parent  # Go up from scripts/ to root
    cache_base = root_dir / ".cache" / "tasks"
    if cache_base.exists():
        # Look for any dataset directory (there should only be one UUID-based directory)
        for item in cache_base.iterdir():
            if item.is_dir() and is_valid_uuid(item.name):
                metadata_file = item / "metadata.json"
                if metadata_file.exists():
                    try:
                        with open(metadata_file) as f:
                            metadata = json.load(f)
                            cached_uuid = metadata.get('dataset_id')
                            cached_slug = metadata.get('dataset_slug')
                            # If user provided slug matches cached slug, or user provided UUID matches cached UUID
                            if (cached_slug == dataset_slug_or_id) or (cached_uuid == dataset_slug_or_id):
                                dataset_uuid = cached_uuid
                                print_verbose(f"Using cached dataset UUID: {dataset_uuid}", args.verbose)
                                break
                    except:
                        pass
    
    # If not found in cache, resolve via API
    if not dataset_uuid:
        if is_valid_uuid(dataset_slug_or_id):
            # User provided a UUID directly
            dataset_uuid = dataset_slug_or_id
            print_verbose(f"Using dataset UUID: {dataset_uuid}", args.verbose)
        else:
            # User provided a slug, resolve it to UUID
            print_info(f"Resolving dataset slug '{args.dataset}'...")
            success, data, error_dict, http_code = api_client.call(
                f"/v1/external/datasets/{args.dataset}/tasks?limit=1",
                "dataset_list"
            )
            if not success:
                error_msg = error_dict.get('message', 'Unknown error') if error_dict else 'Unknown error'
                print_error(f"Failed to resolve dataset: {error_msg}")
                sys.exit(1)
            
            # Extract dataset UUID from response
            data_obj = data.get('data', {})
            dataset_uuid = data_obj.get('dataset_id')
            
            if not dataset_uuid or not is_valid_uuid(dataset_uuid):
                print_error(f"Invalid dataset UUID received from API: {dataset_uuid}")
                sys.exit(1)
            
            print_verbose(f"Resolved to UUID: {dataset_uuid}", args.verbose)
    
    # Use slug/name for display, UUID for cache directory
    dataset_id = dataset_slug_or_id  # For API calls (accepts both slug and UUID)
    
    # Determine the slug for display/metadata (use original input if it's not a UUID)
    dataset_slug_for_display = dataset_slug_or_id if not is_valid_uuid(dataset_slug_or_id) else None
    
    # Worker mode detection
    is_worker_mode = args.worker_id is not None and args.total_workers is not None
    
    # Initialize cache with UUID (stable identifier) and optional worker_id
    cache = CacheManager(dataset_uuid, output_dir, args.verbose, worker_id=args.worker_id, dataset_slug=dataset_slug_for_display)
    
    # Worker mode: Skip resume detection and task fetching (managed by tasks.sh)
    if is_worker_mode:
        print_info(f"Worker {args.worker_id}/{args.total_workers} starting...")
        
        # Load dataset_slug from metadata.json if available
        if cache.metadata_file.exists():
            try:
                with open(cache.metadata_file) as f:
                    metadata = json.load(f)
                    if cache.dataset_slug is None:
                        cache.dataset_slug = metadata.get('dataset_slug')
            except:
                pass
        
        # Check if worker-specific all.N.jsonl exists
        if not cache.all_tasks_file.exists():
            print_error(f"Worker task file not found: {cache.all_tasks_file}")
            print_info("This file should be created by tasks.sh orchestrator")
            sys.exit(1)
        
        # Cache directories should already exist (created by tasks.sh)
        output_dir.mkdir(parents=True, exist_ok=True)
        
        # Get task count from worker's file
        with open(cache.all_tasks_file) as f:
            task_count = sum(1 for _ in f)
    else:
        # Standalone mode: Normal resume and fetch logic (automatic)
        can_resume, pending, in_progress, completed = cache.check_resume()
        resume_mode = can_resume
        
        if can_resume:
            remaining = pending + in_progress
            print_info(f"Resuming dataset '{args.dataset}' ({remaining} tasks remaining, {completed} completed)")
        
        # Initialize cache directories
        cache.init_cache(force_fresh=not resume_mode, resume=resume_mode)
        output_dir.mkdir(parents=True, exist_ok=True)
        
        # Fetch tasks if not resuming
        if not resume_mode or not cache.metadata_file.exists():
            task_count = fetch_all_tasks(
                api_client, dataset_id, cache, task_ids,
                args.exclude_on_hold, args.exclude_unresolved_conversations,
                args.verbose
            )
            
            if task_count == 0:
                print_error("No tasks found")
                sys.exit(1)
            
            # Populate pending tasks
            if not populate_pending_tasks(cache, args.verbose):
                print_error("Failed to populate pending tasks")
                sys.exit(1)
    
    # Get task count
    if not is_worker_mode:
        try:
            with open(cache.metadata_file) as f:
                metadata = json.load(f)
                task_count = metadata['total_tasks']
        except:
            print_error("Failed to read metadata")
            sys.exit(1)
    
    # Calculate concurrency
    min_concurrency = 2
    max_concurrency = 60  # Threading works well up to ~60 for I/O-bound tasks
    
    if args.parallel:
        concurrency = min(max(args.parallel, min_concurrency), max_concurrency)
        if args.parallel > max_concurrency:
            print_warning(f"Requested {args.parallel} threads, capping at {max_concurrency}")
            print_info(f"💡 For >60 concurrent downloads, consider async/await implementation")
        elif args.parallel < min_concurrency:
            print_warning(f"Requested {args.parallel} threads, using minimum of {min_concurrency}")
        print_info(f"Using specified concurrency: {concurrency} parallel downloads")
    else:
        concurrency = calculate_default_concurrency(task_count)
        print_info(f"Auto-detected concurrency: {concurrency} parallel downloads (threading)")
    
    if not args.quiet:
        print_enhanced_header(args.dataset, task_count, concurrency, args.worker_id, args.total_workers)
        print_colored("📥 Starting Download...", Colors.BOLD)
        print()
    
    # Collect tasks to download
    # Workers: read from assigned all.N.jsonl file
    # Standalone: scan pending directory
    pending_tasks = []
    
    if is_worker_mode:
        # Worker mode: Only process tasks from our assigned file
        with open(cache.all_tasks_file) as f:
            for line in f:
                if line.strip():
                    task = json.loads(line.strip())
                    pending_tasks.append(task['id'])
    else:
        # Standalone mode: Scan entire pending directory
        for shard_dir in cache.pending_dir.iterdir():
            if shard_dir.is_dir():
                for task_file in shard_dir.iterdir():
                    pending_tasks.append(task_file.name)
    
    if not pending_tasks:
        if not args.quiet:
            print_info("No tasks to download")
        sys.exit(0)
    
    if not args.quiet:
        print_info(f"Processing {len(pending_tasks)} pending tasks...")
    
    # Download tasks with ThreadPoolExecutor
    downloader = TaskDownloader(api_client, cache, output_dir, args.overwrite, args.verbose)
    start_time = time.time()
    
    with ThreadPoolExecutor(max_workers=concurrency) as executor:
        futures = {executor.submit(downloader.download_task, task_id): task_id 
                  for task_id in pending_tasks}
        
        # Process completed tasks
        for future in as_completed(futures):
            result = future.result()
            downloader.process_result(result)
            
            # Print progress
            completed = downloader.completed
            failed = downloader.failed
            total = len(pending_tasks)
            elapsed = time.time() - start_time
            rate = completed / elapsed if elapsed > 0 else 0
            
            if not args.quiet:
                print_colored(
                    f"\r  ✓ {completed} ok  ✗ {failed} failed  ⚡ {rate:.1f}/s  {completed}/{total}",
                    Colors.GREEN,
                    end=""
                )
    
    if not args.quiet:
        print()  # New line after progress
    
    elapsed_time = time.time() - start_time
    # Use downloader counts (this session only), not cache counts (all previous runs)
    successful = downloader.completed
    failed = downloader.failed
    data_size = calculate_data_size(output_dir)
    
    if not args.quiet:
        print_summary(len(pending_tasks), successful, failed, elapsed_time, data_size, cache, output_dir)
    
    # Exit code
    sys.exit(0 if failed == 0 else 1)

if __name__ == '__main__':
    try:
        main()
    except KeyboardInterrupt:
        print()
        print_warning("Download interrupted by user")
        sys.exit(130)
    except Exception as e:
        print_error(f"Unexpected error: {e}")
        import traceback
        traceback.print_exc()
        sys.exit(1)