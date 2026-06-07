/**
 * grade.js — Standalone grading & bootstrap script
 *
 * Inject via: <script src="/grade.js"></script>
 * Or in browser console: fetch('/grade.js').then(r=>r.text()).then(eval)
 *
 * Exposes:
 *   window.bootstrap(payload) — stores payload in localStorage
 *   window.grade(payload)     — grades a task; auto-fills task_key from bootstrap if not provided
 *
 * bootstrap payload shape: { task_id, task_type, websites, start_url, task_statement, ... }
 * grade payload shape:     { task_key?, final_answer? }
 * grade returns:           { status, metadata, score, pass_threshold }
 */
(function () {
  "use strict";

  var STORAGE_KEY = "rl_bootstrap_payload";
  var PASS_THRESHOLD = 1;

  /**
   * @param {object} payload — full bootstrap payload (must include task_id)
   * @returns {{ status: string, payload: object }}
   */
  function bootstrap(payload) {
    if (!payload || !payload.task_id) {
      return {
        status: "error",
        error: "Missing required field: task_id",
      };
    }

    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
    } catch (err) {
      return {
        status: "error",
        error: "Failed to write to localStorage: " + (err && err.message ? err.message : String(err)),
      };
    }

    return {
      status: "ok",
      payload: payload,
    };
  }

  /**
   * @param {{ task_key?: string, final_answer?: string }} payload
   * @returns {Promise<{ status: string, metadata: object, score: number, pass_threshold: number }>}
   */
  async function grade(payload) {
    var taskKey = (payload && payload.task_key) || "";

    if (!taskKey) {
      try {
        var stored = localStorage.getItem(STORAGE_KEY);
        if (stored) {
          var parsed = JSON.parse(stored);
          taskKey = parsed.task_id || "";
        }
      } catch (_) { }
    }

    if (!taskKey) {
      return {
        status: "error",
        metadata: { error: "Missing task_key: not provided and no bootstrap payload found in localStorage" },
        score: 0.0,
        pass_threshold: PASS_THRESHOLD,
      };
    }

    var requestBody = {
      task_key: taskKey,
      model_response: payload && payload.final_answer !== undefined ? payload.final_answer : "",
    };

    try {
      var response = await fetch("/api/grade", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(requestBody),
      });

      if (!response.ok) {
        var errorText = "";
        try {
          errorText = await response.text();
        } catch (_) { }
        return {
          status: "error",
          metadata: {
            error: "API request failed",
            http_status: response.status,
            detail: errorText,
          },
          score: 0.0,
          pass_threshold: PASS_THRESHOLD,
        };
      }

      var data = await response.json();

      return {
        status: "complete",
        metadata: data.metadata || {},
        score: typeof data.reward === "number" ? data.reward : 0.0,
        pass_threshold: PASS_THRESHOLD,
      };
    } catch (err) {
      return {
        status: "error",
        metadata: { error: err && err.message ? err.message : String(err) },
        score: 0.0,
        pass_threshold: PASS_THRESHOLD,
      };
    }
  }

  window.bootstrap = bootstrap;
  window.grade = grade;
})();
