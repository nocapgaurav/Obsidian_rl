#!/usr/bin/env bash
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "$0")"/.. && pwd)"
CONFIG_FILE="${REPO_ROOT}/app.config"

if [ ! -f "$CONFIG_FILE" ]; then
  echo "Missing app.config at $CONFIG_FILE"
  exit 1
fi

CONFIG_OUTPUT=$(python3 - "$CONFIG_FILE" <<'PY'
import json, sys, pathlib
config_path = pathlib.Path(sys.argv[1])
data = json.loads(config_path.read_text())
for key in ("aws_account_id", "aws_region", "ecr_repository", "current_version"):
    print(data.get(key, ""))
PY
)

AWS_ACCOUNT_ID=$(echo "$CONFIG_OUTPUT" | sed -n '1p')
AWS_REGION=$(echo "$CONFIG_OUTPUT" | sed -n '2p')
ECR_REPO=$(echo "$CONFIG_OUTPUT" | sed -n '3p')
CURRENT_VERSION=$(echo "$CONFIG_OUTPUT" | sed -n '4p')
CURRENT_VERSION="${CURRENT_VERSION:-0.0.0}"

prompt_for_value() {
  local var_name=$1
  local prompt=$2
  local secret=${3:-false}
  if [ "$secret" = true ]; then
    read -srp "$prompt" value
    echo
  else
    read -rp "$prompt" value
  fi
  echo "$value"
}

if [ -z "$AWS_ACCOUNT_ID" ]; then
  AWS_ACCOUNT_ID=$(prompt_for_value "aws_account_id" "Enter AWS account ID: ")
fi
if [ -z "$AWS_REGION" ]; then
  AWS_REGION=$(prompt_for_value "aws_region" "Enter AWS region: ")
fi
if [ -z "$ECR_REPO" ]; then
  ECR_REPO=$(prompt_for_value "ecr_repository" "Enter ECR repository name: ")
fi

if [ -z "${AWS_ACCESS_KEY_ID:-}" ]; then
  AWS_ACCESS_KEY_ID=$(prompt_for_value "AWS_ACCESS_KEY_ID" "AWS_ACCESS_KEY_ID not found. Enter value: ")
  export AWS_ACCESS_KEY_ID
fi
if [ -z "${AWS_SECRET_ACCESS_KEY:-}" ]; then
  AWS_SECRET_ACCESS_KEY=$(prompt_for_value "AWS_SECRET_ACCESS_KEY" "AWS_SECRET_ACCESS_KEY not found. Enter value: " true)
  export AWS_SECRET_ACCESS_KEY
fi

REGISTRY="${AWS_ACCOUNT_ID}.dkr.ecr.${AWS_REGION}.amazonaws.com"

echo "Authenticating with ECR"
aws ecr get-login-password --region "$AWS_REGION" | docker login --username AWS --password-stdin "$REGISTRY"

# Create ECR repository if it doesn't exist
REPO_EXISTS=false
echo "Checking if ECR repository exists..."
if ! aws ecr describe-repositories --repository-names "$ECR_REPO" --region "$AWS_REGION" &> /dev/null; then
  echo "Creating ECR repository $ECR_REPO..."
  aws ecr create-repository --repository-name "$ECR_REPO" --region "$AWS_REGION"
  REPO_EXISTS=false
else
  echo "ECR repository $ECR_REPO already exists"
  REPO_EXISTS=true
fi

# Determine next version
# For new repositories or if no images exist, use config file version
# For existing repositories, try to get the highest version tag from ECR
BASE_VERSION=$(python3 - "$CONFIG_FILE" <<'PY'
import json, sys, pathlib
config_path = pathlib.Path(sys.argv[1])
data = json.loads(config_path.read_text())
current = data.get("current_version") or "0.0.0"
print(current)
PY
)

if [ "$REPO_EXISTS" = true ]; then
  # Try to get all image tags and find the highest version tag
  # This handles the case where repository exists but might be empty
  IMAGE_TAGS=$(aws ecr list-images \
    --repository-name "$ECR_REPO" \
    --region "$AWS_REGION" \
    --query 'imageIds[?imageTag!=`null`].imageTag' \
    --output text 2>/dev/null || echo "")
  
  if [ -n "$IMAGE_TAGS" ]; then
    # Filter for version-like tags (X.Y.Z format) and find highest
    HIGHEST_TAG=$(echo "$IMAGE_TAGS" | tr '\t' '\n' | grep -E '^[0-9]+\.[0-9]+\.[0-9]+$' | sort -V | tail -n 1 || echo "")
    
    if [ -n "$HIGHEST_TAG" ]; then
      echo "Found highest version tag in ECR: $HIGHEST_TAG"
      BASE_VERSION="$HIGHEST_TAG"
    else
      echo "No version tags found in ECR, using config version: $BASE_VERSION"
    fi
  else
    echo "Repository exists but has no images, using config version: $BASE_VERSION"
  fi
else
  echo "New repository, using config version: $BASE_VERSION"
fi

# Calculate next version by incrementing patch
next_version=$(python3 - "$BASE_VERSION" <<'PY'
import sys
current = sys.argv[1] if len(sys.argv) > 1 else "0.0.0"
parts = current.split(".")
while len(parts) < 3:
    parts.append("0")
major, minor, patch = parts[:3]
try:
    patch_num = int(patch)
except ValueError:
    patch_num = 0
new_version = f"{major}.{minor}.{patch_num + 1}"
print(new_version)
PY
)

IMAGE_URI="${REGISTRY}/${ECR_REPO}:${next_version}"
IMAGE_URI_LATEST="${REGISTRY}/${ECR_REPO}:latest"

# Setup buildx builder if needed
echo "Setting up multi-platform builder..."
docker buildx create --use --name multiplatform-builder 2>/dev/null || true
docker buildx inspect --bootstrap

echo "Building and pushing image ${IMAGE_URI} (also tagging as latest)"
docker buildx build \
  --platform linux/amd64,linux/arm64 \
  -f "${REPO_ROOT}/Dockerfile" \
  -t "$IMAGE_URI" \
  -t "$IMAGE_URI_LATEST" \
  --push \
  "$REPO_ROOT"

python3 - "$CONFIG_FILE" "$AWS_ACCOUNT_ID" "$AWS_REGION" "$ECR_REPO" "$next_version" <<'PY'
import json, pathlib, sys
config_path = pathlib.Path(sys.argv[1])
data = json.loads(config_path.read_text())
data["aws_account_id"] = sys.argv[2]
data["aws_region"] = sys.argv[3]
data["ecr_repository"] = sys.argv[4]
data["current_version"] = sys.argv[5]
config_path.write_text(json.dumps(data, indent=2) + "\n")
print(f"Updated {config_path} to version {sys.argv[5]}")
PY

echo "Push complete. New version: ${next_version}"
