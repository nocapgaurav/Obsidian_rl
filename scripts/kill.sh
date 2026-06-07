#!/bin/bash

kill_port() {
    PORT=$1
    echo "Checking port $PORT ..."

    PIDS=$(lsof -t -i:$PORT)

    if [ -z "$PIDS" ]; then
        echo "No process found on port $PORT."
    else
        echo "Killing processes on port $PORT: $PIDS"
        kill -9 $PIDS
    fi
}

echo ""
echo "🔪 Killing backend (8000) and frontend (3000)..."
echo ""

kill_port 8000
kill_port 3000

echo ""
echo "✅ Done. All killed yay"
echo ""