#!/bin/bash

# =============================================================================
# DREAMLINER TASK DOWNLOAD SCRIPT (Multi-Process Orchestrator)
# =============================================================================
#
# Orchestrates multiple tasks.py worker processes for optimal parallel downloads.
# Each worker runs its own threads, avoiding GIL contention.
#
# QUICK START:
#   ./tasks.sh --dataset intercom --api-key sk_xxx
#   ./tasks.sh --dataset intercom --api-key sk_xxx -p 48
#   ./tasks.sh --help
#
# FEATURES:
#   - Multi-process parallelism (avoids Python GIL)
#   - Smart caching with resume capability
#   - Progress tracking with ETA
#   - Automatic retry for failed tasks
#   - Task validation against output directory
#
# =============================================================================

set -euo pipefail

# --- Colors ---
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
CYAN='\033[0;36m'
NC='\033[0m'
BOLD='\033[1m'

# --- Helper Functions ---
print_error() { echo -e "${RED}✗ $1${NC}" >&2; }
print_success() { echo -e "${GREEN}✓ $1${NC}"; }
print_warning() { echo -e "${YELLOW}⚠ $1${NC}"; }
print_info() { echo -e "${BLUE}ℹ $1${NC}"; }
print_verbose() { [ "${VERBOSE:-0}" -eq 1 ] && echo -e "${CYAN}  → $1${NC}" || true; }

# --- Check Dependencies ---
check_python() {
    if ! command -v python3 &>/dev/null; then
        print_error "Python 3.8+ is required"
        exit 1
    fi
}

check_requests() {
    if ! python3 -c "import requests" 2>/dev/null; then
        print_info "Installing Python 'requests' library..."
        pip3 install --user requests &>/dev/null || {
            print_error "Failed to install requests. Install manually: pip3 install requests"
            exit 1
        }
        print_success "Installed requests library"
    fi
}

get_cpu_count() {
    if command -v nproc &>/dev/null; then
        nproc
    elif command -v sysctl &>/dev/null; then
        sysctl -n hw.ncpu
    else
        echo "4"
    fi
}

# --- Parse Arguments ---
DATASET=""
PARALLEL=""
OUTPUT_DIR="grader/tasks"
API_KEY="${LAB_API_KEY:-}"
TASKS=""
EXCLUDE_ON_HOLD=""
EXCLUDE_UNRESOLVED=""
OVERWRITE=""
CLEAN=""
VERBOSE=0

while [[ $# -gt 0 ]]; do
    case $1 in
        -d|--dataset) DATASET="$2"; shift 2 ;;
        -p|--parallel) PARALLEL="$2"; shift 2 ;;
        -o|--output) OUTPUT_DIR="$2"; shift 2 ;;
        -k|--api-key) API_KEY="$2"; shift 2 ;;
        -t|--tasks) TASKS="$2"; shift 2 ;;
        --exclude-on-hold) EXCLUDE_ON_HOLD="--exclude-on-hold"; shift ;;
        --exclude-unresolved-conversations) EXCLUDE_UNRESOLVED="--exclude-unresolved-conversations"; shift ;;
        --overwrite) OVERWRITE="--overwrite"; shift ;;
        --clean) CLEAN="1"; shift ;;
        -v|--verbose) VERBOSE=1; shift ;;
        -h|--help)
            cat << 'EOF'
╔═══════════════════════════════════════════════════════════════════╗
║           DREAMLINER TASK DOWNLOADER - HELP                       ║
╚═══════════════════════════════════════════════════════════════════╝

USAGE:
  ./tasks.sh --dataset <slug_or_id> [options]

REQUIRED ARGUMENTS:
  -d, --dataset <slug>     Dataset slug or UUID
  -k, --api-key <key>      API key (or set LAB_API_KEY env var)

OPTIONAL ARGUMENTS:
  -p, --parallel <num>     Total concurrent downloads (default: 16, max: 48)
                           Automatically distributes across multiple workers
                           (16 threads per worker)
  
  -o, --output <dir>       Output directory (default: grader/tasks)
  
  -t, --tasks <ids>        Download specific tasks (comma-separated UUIDs)
                           Example: --tasks uuid1,uuid2,uuid3
  
  --exclude-on-hold        Skip tasks with status "on_hold"
  
  --exclude-unresolved-conversations
                           Skip tasks with unresolved conversations
  
  --overwrite              Clear cache for this dataset and re-download all tasks
  
  --clean                  Clear task directories from output AND cache (fresh start)
                           Note: Only removes directories in output, preserves files
  
  -v, --verbose            Show detailed debug output
  
  -h, --help               Show this help message

EXAMPLES:

  # Basic usage - download entire dataset
  ./tasks.sh -d intercom -k sk_live_xxx

  # High-speed download with 48 concurrent connections
  ./tasks.sh -d intercom -p 48 -k sk_live_xxx

  # Download specific tasks only
  ./tasks.sh -d intercom -t task-uuid-1,task-uuid-2 -k sk_live_xxx

  # Fresh download (clean everything first)
  ./tasks.sh -d intercom --clean -k sk_live_xxx

  # Re-download all tasks (clears dataset cache)
  ./tasks.sh -d intercom --overwrite -k sk_live_xxx

  # Download excluding on-hold tasks
  ./tasks.sh -d intercom --exclude-on-hold -k sk_live_xxx

  # Verbose mode for debugging
  ./tasks.sh -d intercom -v -k sk_live_xxx

CONCURRENCY:
  - Default: 16 concurrent downloads (1 worker × 16 threads)
  - With -p 32: 2 workers × 16 threads = 32 total
  - With -p 48: 3 workers × 16 threads = 48 total
  - Each worker runs in a separate process to avoid Python GIL

CACHING & RESUME:
  - Cache location: .cache/tasks/<dataset-uuid>/
  - Tracks: pending/, in_progress/, completed/
  - Resume is AUTOMATIC - interrupted tasks are recovered on restart
  - Validates completed tasks against output directory
  - Re-queues tasks with missing output files
  - Use --clean to clear task directories from output + all caches
  - Use --overwrite to clear this dataset's cache only

ENVIRONMENT VARIABLES:
  LAB_API_KEY             Set this to avoid passing -k on command line
                          Example: export LAB_API_KEY=sk_live_xxx

EXIT CODES:
  0    Success - all tasks downloaded
  1    Error - failed validation, API error, or interrupted

For more information, visit: https://dreamliner.scaler.com/docs

EOF
            exit 0
            ;;
        *) print_error "Unknown option: $1"; exit 1 ;;
    esac
done

# --- Validate ---
if [ -z "$DATASET" ]; then
    print_error "Dataset required (-d/--dataset)"
    echo ""
    echo "Usage: $0 --dataset <slug_or_id> --api-key <key> [options]"
    echo "Run '$0 --help' for more information"
    exit 1
fi

if [ -z "$API_KEY" ]; then
    print_error "API key required (-k/--api-key or LAB_API_KEY)"
    echo ""
    echo "Usage: $0 --dataset <slug_or_id> --api-key <key> [options]"
    echo "Run '$0 --help' for more information"
    exit 1
fi

# Validate parallel parameter (max 48)
if [ -n "$PARALLEL" ]; then
    if [ "$PARALLEL" -gt 48 ]; then
        print_error "Parallel downloads cannot exceed 48 (requested: $PARALLEL)"
        exit 1
    fi
fi

# --- Check Dependencies ---
check_python
check_requests

# --- Setup Paths ---
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TASKS_PY="$SCRIPT_DIR/scripts/tasks.py"
OUTPUT_DIR_ABS="$(mkdir -p "$OUTPUT_DIR" && cd "$OUTPUT_DIR" && pwd)"

[ ! -f "$TASKS_PY" ] && { print_error "tasks.py not found: $TASKS_PY"; exit 1; }

# --- Pre-fetch Cache Handling ---
# Determine if we need to clear cache before fetching
CACHE_BASE="$SCRIPT_DIR/.cache/tasks"

# --- Clean Mode: Clear both OUTPUT_DIR and cache ---
if [ -n "$CLEAN" ]; then
    print_warning "Clean mode: Clearing output directory and cache"
    
    # Clean output directory (only remove directories, keep files)
    if [ -d "$OUTPUT_DIR_ABS" ] && [ -n "$OUTPUT_DIR_ABS" ]; then
        DIR_COUNT=$(find "$OUTPUT_DIR_ABS" -mindepth 1 -maxdepth 1 -type d 2>/dev/null | wc -l | tr -d ' ')
        if [ "$DIR_COUNT" -gt 0 ]; then
            find "$OUTPUT_DIR_ABS" -mindepth 1 -maxdepth 1 -type d -exec rm -rf {} + 2>/dev/null || true
            print_success "✓ Output directory cleaned: $OUTPUT_DIR_ABS (removed $DIR_COUNT directories)"
        else
            print_info "Output directory has no subdirectories to clean"
        fi
    fi
    
    # Clean entire cache
    if [ -d "$CACHE_BASE" ] && [ -n "$CACHE_BASE" ]; then
        if [ -n "$(ls -A "$CACHE_BASE" 2>/dev/null)" ]; then
            rm -rf "$CACHE_BASE"/* 2>/dev/null || true
            print_success "✓ Cache directory cleaned: $CACHE_BASE"
        else
            print_info "Cache directory already empty"
        fi
    fi
fi

SHOULD_CLEAR_CACHE=false

# Skip if --clean already cleared everything
if [ -z "$CLEAN" ] && ([ -n "$TASKS" ] || [ -n "$OVERWRITE" ]); then
    SHOULD_CLEAR_CACHE=true
fi

# If cache exists, try to determine the dataset UUID for targeted clearing
if [ "$SHOULD_CLEAR_CACHE" = true ] && [ -d "$CACHE_BASE" ]; then
    EXISTING_UUID=$(ls "$CACHE_BASE" 2>/dev/null | head -1)
    if [ -n "$EXISTING_UUID" ]; then
        EXISTING_CACHE_DIR="$CACHE_BASE/$EXISTING_UUID"
        if [ -d "$EXISTING_CACHE_DIR" ]; then
            print_warning "Clearing existing cache..."
            rm -rf "${EXISTING_CACHE_DIR:?}"
            print_success "Cache cleared"
        fi
    fi
fi

# --- Calculate Parallelism ---
MAX_THREADS_PER_WORKER=16  # Maximum threads per worker
DEFAULT_PARALLEL=16        # Default: 1 worker with 16 threads

if [ -n "$PARALLEL" ]; then
    TOTAL_PARALLEL=$PARALLEL
else
    TOTAL_PARALLEL=$DEFAULT_PARALLEL
fi

# Calculate number of workers using ceiling division: ceil(parallel / 16)
NUM_WORKERS=$(((TOTAL_PARALLEL + MAX_THREADS_PER_WORKER - 1) / MAX_THREADS_PER_WORKER))
[ $NUM_WORKERS -lt 1 ] && NUM_WORKERS=1

# Calculate actual threads per worker (evenly distributed)
THREADS_PER_WORKER=$((TOTAL_PARALLEL / NUM_WORKERS))

# Calculate actual total concurrency (may be less than requested due to integer division)
ACTUAL_TOTAL=$((NUM_WORKERS * THREADS_PER_WORKER))

# Warn if actual concurrency is less than requested
if [ "$ACTUAL_TOTAL" -lt "$TOTAL_PARALLEL" ]; then
    print_verbose "Adjusted concurrency from $TOTAL_PARALLEL to $ACTUAL_TOTAL (rounded down for even worker distribution)"
fi

# Build common flags
VERBOSE_FLAG=""
[ "$VERBOSE" -eq 1 ] && VERBOSE_FLAG="--verbose"

# --- Standalone vs Orchestrator Mode ---
CACHE_BASE="$SCRIPT_DIR/.cache/tasks"

if [ $NUM_WORKERS -eq 1 ]; then
    # Standalone mode: Just run tasks.py directly (it handles everything)
    print_info "Running in standalone mode..."
    exec python3 "$TASKS_PY" \
        --dataset "$DATASET" \
        --output "$OUTPUT_DIR_ABS" \
        --api-key "$API_KEY" \
        --parallel $THREADS_PER_WORKER \
        ${TASKS:+--tasks "$TASKS"} \
        ${EXCLUDE_ON_HOLD:+--exclude-on-hold} \
        ${EXCLUDE_UNRESOLVED:+--exclude-unresolved-conversations} \
        ${OVERWRITE:+--overwrite} \
        $VERBOSE_FLAG
fi

# --- Orchestrator Mode: Fetch tasks inline ---
if [ -n "$TASKS" ]; then
    print_info "Fetching metadata for specific tasks..."
else
    print_info "Fetching task list from API..."
fi

# Convert bash flags to 0/1 for Python
EXCLUDE_ON_HOLD_FLAG="0"
[ -n "$EXCLUDE_ON_HOLD" ] && EXCLUDE_ON_HOLD_FLAG="1"
EXCLUDE_UNRESOLVED_FLAG="0"
[ -n "$EXCLUDE_UNRESOLVED" ] && EXCLUDE_UNRESOLVED_FLAG="1"
VERBOSE_NUM="${VERBOSE:-0}"

print_verbose "Python script: $TASKS_PY"
print_verbose "Cache base: $CACHE_BASE"
print_verbose "Output dir: $OUTPUT_DIR_ABS"

# Import the fetch functions from tasks.py and use them inline
# Run Python script and capture only the UUID (stderr goes to terminal for progress)
PYTHON_OUTPUT=$(python3 -u -c "
import sys, json, os
from pathlib import Path

try:
    # Add tasks.py directory to Python path
    tasks_py_dir = Path('$TASKS_PY').parent
    sys.path.insert(0, str(tasks_py_dir))

    # Import from tasks.py
    from tasks import APIClient, CacheManager, fetch_all_tasks, populate_pending_tasks, is_valid_uuid, API_URL
except Exception as e:
    print(f'✗ Import error: {e}', file=sys.stderr)
    import traceback
    traceback.print_exc(file=sys.stderr)
    sys.exit(1)

# Parse arguments from environment
api_key = '$API_KEY'
dataset_slug = '$DATASET'
cache_base = Path('$CACHE_BASE')
task_ids_str = '${TASKS:-}'
exclude_on_hold = $EXCLUDE_ON_HOLD_FLAG == 1
exclude_unresolved = $EXCLUDE_UNRESOLVED_FLAG == 1
verbose = $VERBOSE_NUM == 1

# Initialize API client
api_client = APIClient(API_URL, api_key, verbose=verbose)

# Resolve dataset UUID (check cache first)
dataset_uuid = None
if cache_base.exists():
    for item in cache_base.iterdir():
        if item.is_dir() and is_valid_uuid(item.name):
            metadata_file = item / 'metadata.json'
            if metadata_file.exists():
                try:
                    with open(metadata_file) as f:
                        metadata = json.load(f)
                        if metadata.get('dataset_slug') == dataset_slug or metadata.get('dataset_id') == dataset_slug:
                            dataset_uuid = metadata.get('dataset_id')
                            if verbose:
                                print(f'ℹ Using cached dataset UUID: {dataset_uuid}', file=sys.stderr)
                            break
                except:
                    pass

if not dataset_uuid:
    if is_valid_uuid(dataset_slug):
        dataset_uuid = dataset_slug
    else:
        print(f'ℹ Resolving dataset slug \\'{dataset_slug}\\'...', file=sys.stderr)
        success, data, error_dict, http_code = api_client.call(
            f'/v1/external/datasets/{dataset_slug}/tasks?limit=1',
            'dataset_list'
        )
        if not success:
            error_msg = error_dict.get('message', 'Unknown error') if error_dict else 'Unknown error'
            print(f'✗ Failed to resolve dataset: {error_msg}', file=sys.stderr)
            sys.exit(1)
        
        data_obj = data.get('data', {})
        dataset_uuid = data_obj.get('dataset_id')
        if not dataset_uuid or not is_valid_uuid(dataset_uuid):
            print(f'✗ Invalid dataset UUID received', file=sys.stderr)
            sys.exit(1)

try:
    # Initialize cache
    dataset_slug_for_display = dataset_slug if not is_valid_uuid(dataset_slug) else None
    cache = CacheManager(dataset_uuid, Path('$OUTPUT_DIR_ABS'), verbose=verbose, dataset_slug=dataset_slug_for_display)
    cache.init_cache(force_fresh=False, resume=False)

    # Parse task IDs if provided
    task_ids = None
    if task_ids_str:
        task_ids = [t.strip() for t in task_ids_str.split(',')]

    # Fetch tasks
    task_count = fetch_all_tasks(
        api_client, dataset_slug, cache, task_ids,
        exclude_on_hold, exclude_unresolved, verbose
    )

    if task_count == 0:
        print('✗ No tasks found', file=sys.stderr)
        sys.exit(1)

    # Populate pending tasks
    if not populate_pending_tasks(cache, verbose):
        print('✗ Failed to populate pending tasks', file=sys.stderr)
        sys.exit(1)

    # Output dataset UUID for shell to capture (stdout only)
    print(dataset_uuid)
    sys.stdout.flush()
except Exception as e:
    print(f'✗ Error during fetch: {e}', file=sys.stderr)
    import traceback
    traceback.print_exc(file=sys.stderr)
    sys.exit(1)
")

PYTHON_EXIT_CODE=$?
if [ $PYTHON_EXIT_CODE -ne 0 ]; then
    print_error "Failed to fetch tasks (exit code: $PYTHON_EXIT_CODE)"
    exit 1
fi

# Extract UUID from output
DATASET_UUID=$(echo "$PYTHON_OUTPUT" | grep -oE '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}' | tail -1)

if [ -z "$DATASET_UUID" ]; then
    print_error "Failed to capture dataset UUID from Python output"
    print_verbose "Python output was: '$PYTHON_OUTPUT'"
    print_error "This usually means the fetch script didn't print the UUID"
    exit 1
fi

print_verbose "Captured dataset UUID: $DATASET_UUID"

CACHE_DIR="$CACHE_BASE/$DATASET_UUID"
ALL_TASKS_FILE="$CACHE_DIR/all.jsonl"

[ ! -f "$ALL_TASKS_FILE" ] && { print_error "Task list not found: $ALL_TASKS_FILE"; exit 1; }

# Clear old failures.jsonl on every run to show only current run's errors
FAILURES_FILE="$CACHE_DIR/failures.jsonl"
if [ -f "$FAILURES_FILE" ]; then
    print_verbose "Clearing old failures log..." "$VERBOSE"
    rm -f "$FAILURES_FILE"
fi

# --- No Overwrite Mode: Merge with existing cache state ---
if [ -z "$OVERWRITE" ] && [ -z "$TASKS" ]; then
    PENDING_DIR="$CACHE_DIR/pending"
    IN_PROGRESS_DIR="$CACHE_DIR/in_progress"
    COMPLETED_DIR="$CACHE_DIR/completed"
    SUCCESS_FILE="$CACHE_DIR/success.jsonl"
    METADATA_FILE="$CACHE_DIR/metadata.json"
    
    # Check if we have existing cache state (resume mode)
    # Must have metadata.json AND (completed tasks OR in_progress tasks) to be a resume scenario
    # Just having pending/ is not enough (it's created during fetch)
    HAS_METADATA=false
    HAS_STATE=false
    
    [ -f "$METADATA_FILE" ] && HAS_METADATA=true
    
    # Check if there are actual files in completed or in_progress (not just empty dirs)
    if [ -d "$COMPLETED_DIR" ] && [ "$(find "$COMPLETED_DIR" -type f | head -1)" ]; then
        HAS_STATE=true
    elif [ -d "$IN_PROGRESS_DIR" ] && [ "$(find "$IN_PROGRESS_DIR" -type f | head -1)" ]; then
        HAS_STATE=true
    fi
    
    if [ "$HAS_METADATA" = true ] && [ "$HAS_STATE" = true ]; then
        print_info "Resuming: Merging cache state with fetched tasks..."
        
        # Step 1: Get all fetched task IDs
        print_info "Extracting fetched task IDs..."
        python3 -c "
import json, sys
try:
    fetched_ids = set()
    with open('$ALL_TASKS_FILE') as f:
        for line in f:
            if line.strip():
                task = json.loads(line.strip())
                fetched_ids.add(task['id'])
    
    # Save to temp file
    with open('$CACHE_DIR/.fetched_ids.txt', 'w') as f:
        for tid in fetched_ids:
            f.write(tid + '\n')
    print(f'✓ Extracted {len(fetched_ids)} fetched task IDs', file=sys.stderr)
except Exception as e:
    import traceback
    print(f'✗ Error extracting task IDs: {e}', file=sys.stderr)
    traceback.print_exc(file=sys.stderr)
    sys.exit(1)
"
        
        if [ $? -ne 0 ]; then
            print_error "Failed to extract fetched task IDs"
            exit 1
        fi
        
        # Step 2: Validate and clean completed directory
        print_info "Validating completed tasks against output directory..."
        CLEANED_COUNT=0
        MISSING_OUTPUT_COUNT=0
        if [ -d "$COMPLETED_DIR" ]; then
            for shard_dir in "$COMPLETED_DIR"/*; do
                [ ! -d "$shard_dir" ] && continue
                shard_name=$(basename "$shard_dir")
                
                for completed_file in "$shard_dir"/*; do
                    [ ! -f "$completed_file" ] && continue
                    task_id=$(basename "$completed_file")
                    
                    # Check 1: Task must be in fetched list
                    if ! grep -q "^${task_id}$" "$CACHE_DIR/.fetched_ids.txt" 2>/dev/null; then
                        rm -f "$completed_file" || true
                        CLEANED_COUNT=$((CLEANED_COUNT + 1))
                        continue
                    fi
                    
                    # Check 2: Task directory must exist in OUTPUT_DIR with files
                    TASK_OUTPUT_DIR="$OUTPUT_DIR_ABS/$task_id"
                    if [ ! -d "$TASK_OUTPUT_DIR" ] || [ ! "$(ls -A "$TASK_OUTPUT_DIR" 2>/dev/null)" ]; then
                        # Task marked completed but output missing - move back to pending
                        PENDING_SHARD="$PENDING_DIR/$shard_name"
                        mkdir -p "$PENDING_SHARD"
                        touch "$PENDING_SHARD/$task_id"
                        rm -f "$completed_file" || true
                        MISSING_OUTPUT_COUNT=$((MISSING_OUTPUT_COUNT + 1))
                    fi
                done
            done
        fi
        
        if [ $CLEANED_COUNT -gt 0 ]; then
            print_info "✓ Cleaned $CLEANED_COUNT tasks not in fetched list"
        fi
        if [ $MISSING_OUTPUT_COUNT -gt 0 ]; then
            print_info "✓ Re-queued $MISSING_OUTPUT_COUNT tasks with missing output files"
        fi
        if [ $CLEANED_COUNT -eq 0 ] && [ $MISSING_OUTPUT_COUNT -eq 0 ]; then
            print_info "✓ All completed tasks are valid"
        fi
        
        # Step 3: Collect pending and in_progress tasks
        print_info "Collecting pending/in-progress tasks..."
        PENDING_TASKS="$CACHE_DIR/.pending_tasks.txt"
        > "$PENDING_TASKS"
        
        for dir in "$PENDING_DIR" "$IN_PROGRESS_DIR"; do
            [ ! -d "$dir" ] && continue
            for shard in "$dir"/*; do
                [ ! -d "$shard" ] && continue
                for task_file in "$shard"/*; do
                    [ ! -f "$task_file" ] && continue
                    # Extract task ID (remove pid suffix if present)
                    filename=$(basename "$task_file")
                    task_id=$(echo "$filename" | sed 's/\.pid-.*//' | sed 's/\.async-.*//')
                    echo "$task_id" >> "$PENDING_TASKS"
                done
            done
        done
        PENDING_COUNT=$(wc -l < "$PENDING_TASKS" | tr -d ' ')
        print_info "✓ Found $PENDING_COUNT pending/in-progress tasks"
        
        # Step 4: Get completed task IDs
        print_info "Counting completed tasks..."
        COMPLETED_TASKS="$CACHE_DIR/.completed_tasks.txt"
        > "$COMPLETED_TASKS"
        
        if [ -d "$COMPLETED_DIR" ]; then
            for shard in "$COMPLETED_DIR"/*; do
                [ ! -d "$shard" ] && continue
                for completed_file in "$shard"/*; do
                    [ ! -f "$completed_file" ] && continue
                    echo "$(basename "$completed_file")" >> "$COMPLETED_TASKS"
                done
            done
        fi
        COMPLETED_COUNT=$(wc -l < "$COMPLETED_TASKS" | tr -d ' ')
        print_info "✓ Found $COMPLETED_COUNT completed tasks"
        
        # Step 5: Merge: (fetched + pending) - completed
        print_info "Merging task lists..."
        python3 -c "
import json, sys

try:
    # Read fetched tasks
    fetched = {}
    with open('$ALL_TASKS_FILE') as f:
        for line in f:
            if line.strip():
                task = json.loads(line.strip())
                fetched[task['id']] = task
    
    # Read pending/in_progress
    pending_ids = set()
    try:
        with open('$PENDING_TASKS') as f:
            for line in f:
                tid = line.strip()
                if tid:
                    pending_ids.add(tid)
    except:
        pass
    
    # Read completed
    completed_ids = set()
    try:
        with open('$COMPLETED_TASKS') as f:
            for line in f:
                tid = line.strip()
                if tid:
                    completed_ids.add(tid)
    except:
        pass
    
    # Merge: all from fetched + pending that are in fetched - completed
    merged_ids = set(fetched.keys()) | (pending_ids & set(fetched.keys()))
    final_ids = merged_ids - completed_ids
    
    # Write merged all.jsonl
    with open('$ALL_TASKS_FILE', 'w') as f:
        for tid in sorted(final_ids):
            if tid in fetched:
                f.write(json.dumps(fetched[tid]) + '\n')
    
    print(f'✓ Merged: {len(final_ids)} tasks to download ({len(completed_ids)} already completed)', file=sys.stderr)
except Exception as e:
    import traceback
    print(f'✗ Error merging tasks: {e}', file=sys.stderr)
    traceback.print_exc(file=sys.stderr)
    sys.exit(1)
"
        
        if [ $? -ne 0 ]; then
            print_error "Failed to merge task lists"
            exit 1
        fi
        
        # Step 6: Clear success.jsonl for fresh tracking
        [ -f "$SUCCESS_FILE" ] && rm -f "$SUCCESS_FILE"
        
        # Step 7: Clear old pending/in_progress
        [ -d "$PENDING_DIR" ] && rm -rf "$PENDING_DIR"
        [ -d "$IN_PROGRESS_DIR" ] && rm -rf "$IN_PROGRESS_DIR"
        
        # Step 8: Repopulate pending directory from merged all.jsonl
        print_info "Repopulating pending tasks..."
        python3 -c "
import json, sys
from pathlib import Path

try:
    cache_dir = Path('$CACHE_DIR')
    pending_dir = cache_dir / 'pending'
    in_progress_dir = cache_dir / 'in_progress'
    
    # Create directories with shards
    pending_dir.mkdir(exist_ok=True)
    in_progress_dir.mkdir(exist_ok=True)
    for i in range(256):
        shard = f'{i:02x}'
        (pending_dir / shard).mkdir(exist_ok=True)
        (in_progress_dir / shard).mkdir(exist_ok=True)
    
    # Populate pending from all.jsonl
    count = 0
    with open('$ALL_TASKS_FILE') as f:
        for line in f:
            if line.strip():
                task = json.loads(line.strip())
                task_id = task['id']
                shard = task_id[:2]
                pending_file = pending_dir / shard / task_id
                pending_file.touch()
                count += 1
    
    print(f'✓ Repopulated {count} pending tasks', file=sys.stderr)
except Exception as e:
    import traceback
    print(f'✗ Error repopulating tasks: {e}', file=sys.stderr)
    traceback.print_exc(file=sys.stderr)
    sys.exit(1)
"
        
        if [ $? -ne 0 ]; then
            print_error "Failed to repopulate pending tasks"
            exit 1
        fi
        
        # Cleanup temp files
        rm -f "$CACHE_DIR/.fetched_ids.txt" "$PENDING_TASKS" "$COMPLETED_TASKS"
        
        print_success "Cache state merged successfully"
    fi
fi

TOTAL_TASKS=$(wc -l < "$ALL_TASKS_FILE" | tr -d ' ')

# Get total dataset size and initial completed count for progress display
METADATA_FILE="$CACHE_DIR/metadata.json"
if [ -f "$METADATA_FILE" ]; then
    DATASET_TOTAL=$(python3 -c "import json; print(json.load(open('$METADATA_FILE')).get('total_tasks', $TOTAL_TASKS))" 2>/dev/null || echo "$TOTAL_TASKS")
else
    DATASET_TOTAL=$TOTAL_TASKS
fi
INITIAL_COMPLETED=$(find "$CACHE_DIR/completed" -type f 2>/dev/null | wc -l | tr -d ' ')

# Check if there are any tasks to download
if [ "$TOTAL_TASKS" -eq 0 ]; then
    print_success "All tasks already completed! Nothing to download."
    exit 0
fi

# --- Split Tasks for Workers ---
if [ $NUM_WORKERS -gt 1 ]; then
    print_info "Splitting $TOTAL_TASKS tasks among $NUM_WORKERS workers..."
    
    cd "$CACHE_DIR"
    
    # Clean up old worker files from previous runs
    rm -f all.[0-9]*.jsonl 2>/dev/null || true
    
    TASKS_PER_WORKER=$((TOTAL_TASKS / NUM_WORKERS + 1))
    
    # Split into worker files
    split -l $TASKS_PER_WORKER -a 3 -d all.jsonl all.temp.
    
    # Rename to all.N.jsonl
    PART_NUM=0
    for part in all.temp.[0-9]*; do
        [ ! -f "$part" ] && continue
        mv "$part" "all.$PART_NUM.jsonl"
        PART_NUM=$((PART_NUM + 1))
    done
    
    # Adjust workers if fewer parts created
    [ $PART_NUM -lt $NUM_WORKERS ] && NUM_WORKERS=$PART_NUM
    
    print_info "✓ Created $PART_NUM worker task files"
    
    cd "$SCRIPT_DIR"
else
    # Single worker, no split needed
    print_info "Running with single worker (use -p for more parallelism)"
fi

# --- Display Configuration ---
echo ""
echo -e "${CYAN}╔═══════════════════════════════════════════════════════════════════╗${NC}"
echo -e "${CYAN}║                    DREAMLINER TASK DOWNLOADER                     ║${NC}"
echo -e "${CYAN}╚═══════════════════════════════════════════════════════════════════╝${NC}"
echo ""
echo -e "  ${BOLD}Dataset:${NC}     $DATASET"
echo -e "  ${BOLD}Tasks:${NC}       $TOTAL_TASKS"
echo -e "  ${BOLD}Workers:${NC}     $NUM_WORKERS processes × $THREADS_PER_WORKER threads"
echo -e "  ${BOLD}Total:${NC}       $ACTUAL_TOTAL concurrent downloads"
echo -e "  ${BOLD}Output:${NC}      $OUTPUT_DIR_ABS"
echo ""
echo -e "${CYAN}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
echo ""

# --- Progress Monitoring (Background) ---
PROGRESS_PID=""

monitor_progress() {
    local prev_completed=0
    local start_time=$(date +%s)
    
    while true; do
        sleep 2
        
        # Count completed (total across all runs)
        local total_completed=$(find "$CACHE_DIR/completed" -type f 2>/dev/null | wc -l | tr -d ' ')
        local pending=$(find "$CACHE_DIR/pending" -type f 2>/dev/null | wc -l | tr -d ' ')
        local in_progress=$(find "$CACHE_DIR/in_progress" -type f 2>/dev/null | wc -l | tr -d ' ')
        
        # Calculate completed in this session
        local session_completed=$((total_completed - INITIAL_COMPLETED))
        
        # Calculate rate (based on this session's downloads)
        local now=$(date +%s)
        local elapsed=$((now - start_time))
        local rate="0"
        if [ $elapsed -gt 0 ] && [ $session_completed -gt 0 ]; then
            rate=$(echo "scale=1; $session_completed / $elapsed" | bc 2>/dev/null || echo "0")
        fi
        
        # Calculate ETA
        local remaining=$((pending + in_progress))
        local eta=""
        if [ "$rate" != "0" ] && [ "$rate" != "0.0" ] && [ $remaining -gt 0 ]; then
            local eta_sec=$(echo "$remaining / $rate" | bc 2>/dev/null || echo "0")
            eta="ETA: ${eta_sec}s"
        fi
        
        # Progress bar (based on total dataset completion)
        local percent=$((total_completed * 100 / DATASET_TOTAL))
        local bar_width=40
        local filled=$((percent * bar_width / 100))
        local bar=""
        for ((i=0; i<filled; i++)); do bar+="█"; done
        for ((i=filled; i<bar_width; i++)); do bar+="░"; done
        
        # Display progress
        printf "\r  [%s] %3d%% ✓ %d/%d  ⟳ %d active  ○ %d pending  ⚡ %s/s  %s" \
            "$bar" "$percent" "$total_completed" "$DATASET_TOTAL" "$in_progress" "$pending" "$rate" "$eta"
        
        # Check if done
        [ $total_completed -ge $DATASET_TOTAL ] && break
        [ $remaining -eq 0 ] && break
    done
    
    echo ""  # New line after progress
}

# Start progress monitoring in background
monitor_progress &
PROGRESS_PID=$!

# --- Setup cleanup handler ---
WORKER_PIDS=()
cleanup() {
    echo ""
    echo -e "${YELLOW}⚠️  Stopping workers...${NC}"
    
    # Kill progress monitor
    kill $PROGRESS_PID 2>/dev/null || true
    
    # Kill all worker processes and their children
    for pid in "${WORKER_PIDS[@]}"; do
        # Kill the worker and all its children
        pkill -P $pid 2>/dev/null || true
        kill $pid 2>/dev/null || true
    done
    
    # Give them a moment to exit gracefully
    sleep 1
    
    # Force kill if still running
    for pid in "${WORKER_PIDS[@]}"; do
        kill -9 $pid 2>/dev/null || true
    done
    
    echo -e "${GREEN}✓ All workers stopped${NC}"
    exit 130
}

trap cleanup SIGINT SIGTERM

# --- Launch Workers ---
START_TIME=$(date +%s)

if [ $NUM_WORKERS -eq 1 ]; then
    # Single worker - run directly
    python3 "$TASKS_PY" \
        --dataset "$DATASET" \
        --output "$OUTPUT_DIR_ABS" \
        --api-key "$API_KEY" \
        --parallel $THREADS_PER_WORKER \
        --quiet \
        $OVERWRITE \
        $VERBOSE_FLAG \
        > /dev/null 2>&1 &
    WORKER_PIDS+=($!)
else
    # Multiple workers - launch in parallel (silent, progress tracked by tasks.sh)
    for ((i=0; i<NUM_WORKERS; i++)); do
        python3 "$TASKS_PY" \
            --dataset "$DATASET" \
            --output "$OUTPUT_DIR_ABS" \
            --api-key "$API_KEY" \
            --parallel $THREADS_PER_WORKER \
            --worker-id $i \
            --total-workers $NUM_WORKERS \
            --quiet \
            $OVERWRITE \
            $VERBOSE_FLAG \
            > /dev/null 2>&1 &
        WORKER_PIDS+=($!)
    done
fi

# Wait for all workers
wait

# Disable trap for normal exit
trap - SIGINT SIGTERM

# Stop progress monitor
kill $PROGRESS_PID 2>/dev/null || true
wait $PROGRESS_PID 2>/dev/null || true

# Check for remaining pending tasks (failed tasks that need retry)
REMAINING_PENDING=$(find "$CACHE_DIR/pending" -type f 2>/dev/null | wc -l | tr -d ' ')
if [ "$REMAINING_PENDING" -gt 0 ]; then
    echo ""
    print_warning "Found $REMAINING_PENDING tasks still pending (failed during download)"
    print_info "Retrying failed tasks..."
    echo ""
    
    # Recreate worker task lists from remaining pending tasks
    cd "$CACHE_DIR"
    
    # Collect all pending task IDs and find their full task data from all.jsonl
    python3 -c "
import json
from pathlib import Path

# Get all pending task IDs
pending_ids = set()
for task_file in Path('pending').rglob('*'):
    if task_file.is_file():
        pending_ids.add(task_file.name)

# Find full task data from all.jsonl
retry_tasks = []
with open('all.jsonl') as f:
    for line in f:
        task = json.loads(line.strip())
        if task['id'] in pending_ids:
            retry_tasks.append(task)

# Write retry tasks
with open('pending_retry.jsonl', 'w') as f:
    for task in retry_tasks:
        f.write(json.dumps(task) + '\n')

print(f'Prepared {len(retry_tasks)} tasks for retry')
" || { print_error "Failed to prepare retry tasks"; cd "$SCRIPT_DIR"; END_TIME=$(date +%s); ELAPSED=$((END_TIME - START_TIME)); }
    
    RETRY_COUNT=$(wc -l < pending_retry.jsonl 2>/dev/null | tr -d ' ')
    if [ "$RETRY_COUNT" -gt 0 ]; then
        if [ $NUM_WORKERS -gt 1 ]; then
            # Split among workers
            TASKS_PER_WORKER=$(($RETRY_COUNT / NUM_WORKERS + 1))
            split -l $TASKS_PER_WORKER -a 3 -d pending_retry.jsonl retry.
            
            # Rename to all.N.jsonl (overwrite previous)
            PART_NUM=0
            for part in retry.[0-9]*; do
                [ "$part" == "pending_retry.jsonl" ] && continue
                [ "$part" == "retry.[0-9]*" ] && continue
                mv "$part" "all.$PART_NUM.jsonl" 2>/dev/null || true
                PART_NUM=$((PART_NUM + 1))
            done
            [ $PART_NUM -lt $NUM_WORKERS ] && NUM_WORKERS=$PART_NUM
            
            cd "$SCRIPT_DIR"
            
            # Launch workers for retry
            WORKER_PIDS=()
            for ((i=0; i<NUM_WORKERS; i++)); do
                python3 "$TASKS_PY" \
                    --dataset "$DATASET" \
                    --output "$OUTPUT_DIR_ABS" \
                    --api-key "$API_KEY" \
                    --parallel $THREADS_PER_WORKER \
                    --worker-id $i \
                    --total-workers $NUM_WORKERS \
                    --quiet \
                    $OVERWRITE \
                    $VERBOSE_FLAG \
                    > /dev/null 2>&1 &
                WORKER_PIDS+=($!)
            done
            wait
        else
            mv pending_retry.jsonl all.jsonl
            cd "$SCRIPT_DIR"
            
            # Single worker retry
            python3 "$TASKS_PY" \
                --dataset "$DATASET" \
                --output "$OUTPUT_DIR_ABS" \
                --api-key "$API_KEY" \
                --parallel $THREADS_PER_WORKER \
                --quiet \
                $OVERWRITE \
                $VERBOSE_FLAG \
                > /dev/null 2>&1
        fi
        
        rm -f "$CACHE_DIR/pending_retry.jsonl" "$CACHE_DIR/retry."[0-9]* 2>/dev/null
        print_success "Retry complete"
    fi
fi

END_TIME=$(date +%s)
ELAPSED=$((END_TIME - START_TIME))

# --- Summary ---
echo ""
echo ""
echo -e "${CYAN}╔═══════════════════════════════════════════════════════════════════╗${NC}"
echo -e "${CYAN}║                      📊 DOWNLOAD COMPLETE                         ║${NC}"
echo -e "${CYAN}╚═══════════════════════════════════════════════════════════════════╝${NC}"
echo ""

# Count results
COMPLETED=$(find "$CACHE_DIR/completed" -type f 2>/dev/null | wc -l | tr -d ' ')
FAILED=0
[ -f "$CACHE_DIR/failures.jsonl" ] && FAILED=$(wc -l < "$CACHE_DIR/failures.jsonl" | tr -d ' ')
PENDING=$(find "$CACHE_DIR/pending" -type f 2>/dev/null | wc -l | tr -d ' ')
IN_PROGRESS=$(find "$CACHE_DIR/in_progress" -type f 2>/dev/null | wc -l | tr -d ' ')

PERCENTAGE=$((COMPLETED * 100 / DATASET_TOTAL))
RATE=$(echo "scale=1; $COMPLETED / $ELAPSED" | bc 2>/dev/null || echo "0.0")
DATA_SIZE=$(du -sh "$OUTPUT_DIR_ABS" 2>/dev/null | awk '{print $1}' || echo "Unknown")

echo -e "  ${GREEN}✅ Success:${NC}   $COMPLETED/$DATASET_TOTAL tasks ($PERCENTAGE%)"
[ $FAILED -gt 0 ] && echo -e "  ${RED}❌ Failed:${NC}    $FAILED tasks"
[ $PENDING -gt 0 ] && echo -e "  ${YELLOW}⏸  Pending:${NC}   $PENDING tasks (can resume)"
[ $IN_PROGRESS -gt 0 ] && echo -e "  ${YELLOW}⟳  Orphaned:${NC}  $IN_PROGRESS tasks (will resume automatically)"
echo -e "  ${BLUE}⏱️  Duration:${NC}  ${ELAPSED}s"
echo -e "  ${YELLOW}⚡ Rate:${NC}      ${RATE} tasks/s"
echo -e "  ${CYAN}💾 Data:${NC}      $DATA_SIZE downloaded"
echo -e "  ${CYAN}📍 Location:${NC}  ${BOLD}$OUTPUT_DIR_ABS${NC}"
echo ""

# Show failures
if [ $FAILED -gt 0 ] && [ -f "$CACHE_DIR/failures.jsonl" ]; then
    echo -e "${CYAN}━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━${NC}"
    echo ""
    echo -e "${RED}📋 Failed Tasks ($FAILED):${NC}"
    echo ""
    
    head -5 "$CACHE_DIR/failures.jsonl" | while IFS= read -r line; do
        TASK_ID=$(echo "$line" | python3 -c "import sys, json; d=json.load(sys.stdin); print(d['task_id'][:16]+'...')" 2>/dev/null || echo "unknown")
        ERROR=$(echo "$line" | python3 -c "import sys, json; d=json.load(sys.stdin); print(f\"[{d.get('error_code','?')}] {d.get('error_message','?')}\")" 2>/dev/null || echo "unknown")
        echo -e "   • ${YELLOW}$TASK_ID${NC}: $ERROR"
    done
    
    [ $FAILED -gt 5 ] && echo "   ... and $((FAILED - 5)) more"
    
    echo ""
    echo -e "${BLUE}💡 What to do:${NC}"
    echo "   • Review: $CACHE_DIR/failures.jsonl"
    echo "   • Retry: ./tasks.sh -d $DATASET --api-key \$API_KEY (auto-resumes failed tasks)"
    echo "   • Support: Share failures.jsonl with Scaler team"
    echo ""
fi

# Exit code
if [ $PENDING -gt 0 ] || [ $IN_PROGRESS -gt 0 ] || [ $FAILED -gt 0 ]; then
    exit 1
else
    exit 0
fi