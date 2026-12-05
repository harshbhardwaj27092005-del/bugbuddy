/**
 * BugBuddy Pyodide Web Worker
 * Lazily loads Pyodide from CDN only when the user runs Python code.
 * Running inside a dedicated Worker allows instant termination on infinite loops.
 */
/* global importScripts, loadPyodide */
'use strict';

const PYODIDE_INDEX_URL = 'https://cdn.jsdelivr.net/pyodide/v0.27.5/full/';
let pyodideReadyPromise = null;

async function ensurePyodide() {
  if (!pyodideReadyPromise) {
    pyodideReadyPromise = (async () => {
      self.postMessage({ type: 'status', text: 'Loading Python runtime (Pyodide)...' });
      importScripts(`${PYODIDE_INDEX_URL}pyodide.js`);
      const py = await loadPyodide({ indexURL: PYODIDE_INDEX_URL });
      return py;
    })();
  }
  return pyodideReadyPromise;
}

self.addEventListener('message', async (event) => {
  const data = event.data || {};
  if (data.type !== 'run') return;

  const runId = data.runId;
  const code = String(data.code || '');

  try {
    const pyodide = await ensurePyodide();
    self.postMessage({ type: 'ready', runId });

    pyodide.globals.set('__bugbuddy_user_code', code);

    const wrapperScript = `
import io, sys, traceback
_buf_out = io.StringIO()
_buf_err = io.StringIO()
_old_out, _old_err = sys.stdout, sys.stderr
sys.stdout, sys.stderr = _buf_out, _buf_err
_ns = {"__name__": "__main__"}
_ok = True
try:
    exec(compile(__bugbuddy_user_code, "<bugbuddy>", "exec"), _ns)
except Exception:
    _ok = False
    traceback.print_exc(file=_buf_err)
finally:
    sys.stdout, sys.stderr = _old_out, _old_err
(_ok, _buf_out.getvalue(), _buf_err.getvalue())
`;

    const resultProxy = await pyodide.runPythonAsync(wrapperScript);
    const resultArr = resultProxy.toJs();
    if (typeof resultProxy.destroy === 'function') {
      resultProxy.destroy();
    }

    const ok = Boolean(resultArr[0]);
    const stdoutText = String(resultArr[1] || '');
    const stderrText = String(resultArr[2] || '');

    self.postMessage({
      type: 'result',
      runId,
      ok,
      stdout: stdoutText,
      stderr: stderrText
    });
  } catch (err) {
    self.postMessage({
      type: 'error',
      runId,
      message: (err && err.message) ? err.message : String(err)
    });
  }
});
