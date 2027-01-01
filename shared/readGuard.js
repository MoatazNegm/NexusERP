// Remembers, per file, whether its last read failed, so nothing overwrites a file that could not be read.
// Imports nothing and touches no file itself; stampOf(file) must return text that changes whenever the file changes.
export function createGuard(stampOf) {
  const files = new Map();

  function stateOf(file) {
    let st = files.get(file);
    if (!st) {
      // failedAt: ISO time of the first failed read since the last good one. stamp: stampOf when the last good read ended.
      // running: how many fresh() calls of this file are running now (reads can nest).
      st = { failedAt: null, stamp: null, running: 0 };
      files.set(file, st);
    }
    return st;
  }

  function stampNow(file) {
    try { return String(stampOf(file)); } catch { return null; }
  }

  function read(file, fresh, older) {
    const st = stateOf(file);
    let result;
    let failure;
    let failed = false;
    st.running++;
    try {
      result = fresh();
    } catch (error) {
      failed = true;
      failure = error;
    } finally {
      st.running--;
    }
    if (!failed) {
      st.failedAt = null;
      st.stamp = stampNow(file);
      return result;
    }
    if (st.failedAt === null) st.failedAt = new Date().toISOString();
    st.stamp = null;
    return older(failure);
  }

  function failedSince(file) {
    return files.get(file)?.failedAt ?? null;
  }

  function mayWrite(file, replace) {
    if (replace) return true;
    const st = files.get(file);
    if (!st) return true;
    if (st.running > 0 || st.failedAt === null) return true;
    // The unreadable file is gone (moved or deleted): there is nothing left to overwrite, and what is written now starts anew.
    if (stampNow(file) !== 'missing') return false;
    st.failedAt = null;
    st.stamp = null;
    return true;
  }

  function replaced(file) {
    const st = files.get(file);
    if (!st) return;
    st.failedAt = null;
    st.stamp = null;
  }

  function check(file, readFile) {
    const st = files.get(file);
    const unchanged = st && st.failedAt === null && st.stamp !== null && st.stamp === stampNow(file);
    if (!unchanged) readFile(file);
    return failedSince(file);
  }

  return { read, failedSince, mayWrite, replaced, check };
}
