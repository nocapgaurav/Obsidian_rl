#!/bin/bash
#
# Portable Database Pull Script - fetches database from S3
#
# Copy this script to any project's scripts/ folder. It reads app.config from
# the project root and downloads the DB based on ecr_repository path convention.
#
# S3 Path: s3://sail-forge/{ecr_repository}/{current_version}/artifacts/data/{pull_db_version}
#
# Required in app.config: ecr_repository. Optional: current_version (default: latest)
# Optional: db_output_file (default: data.db), db_output_dir (default: backend/data/),
# pull_db_version (default: data.db). Fallback: db_filename, local_db_path.
#
# Usage: ./scripts/pull_db.sh [--config /path/to/app.config] [--target-path /path/to/db.db] [--force-pull]
#
# AWS credentials: env vars, ~/.aws/credentials, or IAM role
#
# Requires: jq, AWS CLI
#

set -e

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
CONFIG_FILE="${CONFIG_FILE:-$PROJECT_ROOT/app.config}"

TARGET_DB_PATH=""
FORCE_PULL=""
while [[ $# -gt 0 ]]; do
    case $1 in
        --config)
            CONFIG_FILE="$2"
            shift 2
            ;;
        --target-path)
            TARGET_DB_PATH="$2"
            shift 2
            ;;
        --force-pull)
            FORCE_PULL="1"
            shift
            ;;
        -h|--help)
            echo "Usage: $0 [--config /path/to/app.config] [--target-path /path/to/db.db] [--force-pull]"
            echo ""
            echo "Fetches database from S3 using app.config."
            echo "Logic: DB exists + no --force-pull → skip. DB missing → auto-pull. --force-pull → pull."
            exit 0
            ;;
        *)
            echo "Unknown option: $1"
            exit 1
            ;;
    esac
done

RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m'

print_error() { echo -e "${RED}ERROR: $1${NC}" >&2; }
print_success() { echo -e "${GREEN}✓ $1${NC}"; }
print_warning() { echo -e "${YELLOW}WARNING: $1${NC}"; }

if [ ! -f "$CONFIG_FILE" ]; then
    print_error "Config not found: $CONFIG_FILE"
    exit 1
fi

if ! command -v jq &>/dev/null; then
    print_error "jq is required. Install: brew install jq"
    exit 1
fi

if ! command -v aws &>/dev/null; then
    print_error "AWS CLI is required. Install: https://docs.aws.amazon.com/cli/latest/userguide/getting-started-install.html"
    exit 1
fi

S3_BUCKET="sail-forge"
ECR_REPOSITORY=$(jq -r '.ecr_repository // ""' "$CONFIG_FILE")
CURRENT_VERSION=$(jq -r '.current_version // "latest"' "$CONFIG_FILE")
AWS_REGION=$(jq -r '.aws_region // "ap-south-1"' "$CONFIG_FILE")
DB_OUTPUT_FILE=$(jq -r '.db_output_file // .db_filename // "data.db"' "$CONFIG_FILE")
DB_OUTPUT_DIR=$(jq -r '.db_output_dir // "backend/data/"' "$CONFIG_FILE")
PULL_DB_VERSION=$(jq -r '.pull_db_version // "data.db"' "$CONFIG_FILE")
LOCAL_DB_PATH_REL=$(jq -r '.local_db_path // ""' "$CONFIG_FILE")
[ -z "$LOCAL_DB_PATH_REL" ] && LOCAL_DB_PATH_REL="${DB_OUTPUT_DIR%/}/$DB_OUTPUT_FILE"

[ -z "$TARGET_DB_PATH" ] && TARGET_DB_PATH="$PROJECT_ROOT/$LOCAL_DB_PATH_REL"

if [ -z "$ECR_REPOSITORY" ] || [ "$ECR_REPOSITORY" = "null" ]; then
    print_error "ecr_repository not set in $CONFIG_FILE"
    exit 1
fi

# S3 URL: s3://{bucket}/{ecr_repository}/{current_version}/artifacts/data/{pull_db_version}
S3_URL="s3://${S3_BUCKET}/${ECR_REPOSITORY}/${CURRENT_VERSION}/artifacts/data/${PULL_DB_VERSION}"

# Skip pull: DB exists and no --force-pull
if [ -f "$TARGET_DB_PATH" ] && [ -z "$FORCE_PULL" ]; then
    echo "Database exists at $TARGET_DB_PATH. Skipping pull."
    exit 0
fi

echo "=========================================="
echo "Database S3 Pull"
echo "=========================================="
echo "  S3 URL: $S3_URL"
echo "  Target: $TARGET_DB_PATH"
echo "  Region: $AWS_REGION"
echo ""

TARGET_DIR=$(dirname "$TARGET_DB_PATH")
mkdir -p "$TARGET_DIR"

if ! aws s3 ls "$S3_URL" --region "$AWS_REGION" &>/dev/null; then
    print_error "File not found in S3: $S3_URL"
    exit 1
fi

if aws s3 cp "$S3_URL" "$TARGET_DB_PATH" --region "$AWS_REGION"; then
    FILE_SIZE=$(wc -c < "$TARGET_DB_PATH" | tr -d ' ')
    if [ "$FILE_SIZE" -eq 0 ]; then
        print_error "Downloaded file is empty"
        rm -f "$TARGET_DB_PATH"
        exit 1
    fi
    print_success "Database downloaded successfully"
    if command -v sqlite3 &>/dev/null; then
        if sqlite3 "$TARGET_DB_PATH" "PRAGMA integrity_check;" &>/dev/null; then
            print_success "Integrity check passed"
        else
            print_warning "Integrity check failed - file may be corrupted"
        fi
    fi
else
    print_error "Download failed"
    exit 1
fi
