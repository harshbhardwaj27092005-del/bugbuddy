/**
 * BugBuddy Pyodide Web Worker
 * Lazily loads Pyodide from CDN only when the user runs Python code.
 * Formats tracebacks cleanly to omit internal worker/wrapper frames.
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
    self.postMessage({ type: 'status', text: 'Running Python...' });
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
    _compiled = compile(__bugbuddy_user_code, "main.py", "exec")
    exec(_compiled, _ns)
except SyntaxError as exc:
    _ok = False
    _lines = []
    _ln = getattr(exc, "lineno", None)
    _lines.append(f'  File "main.py", line {_ln}' if _ln else '  File "main.py"')
    _src_line = (getattr(exc, "text", None) or "").rstrip("\\r\\n")
    if _src_line:
        _lines.append(f"    {_src_line}")
        _offset = getattr(exc, "offset", None)
        if isinstance(_offset, int) and _offset > 0:
            _lines.append("    " + (" " * (_offset - 1)) + "^")
    _lines.append(f"{exc.__class__.__name__}: {exc.msg}")
    _buf_err.write("\\n".join(_lines))
except Exception as exc:
    _ok = False
    _tb_frames = [f for f in traceback.extract_tb(exc.__traceback__) if f.filename == "main.py"]
    _out_lines = ["Traceback (most recent call last):"]
    for _frame in _tb_frames:
        _out_lines.append(f'  File "{_frame.filename}", line {_frame.lineno}, in {_frame.name}')
        if _frame.line:
            _out_lines.append(f"    {_frame.line}")
    _out_lines.append(f"{exc.__class__.__name__}: {exc}")
    _buf_err.write("\\n".join(_out_lines))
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
