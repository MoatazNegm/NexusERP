// The two "No RFP Needed" checkbox handlers. A "flag map" holds what the user ticked, over the stored data:
// flags[orderId] for a whole order, flags[`${orderId}_${itemId}_${compId}`] for one part.
export function createNoRfpToggles({ listParts, savePart, setFlags, refresh, showError }) {
  // Reading the data again must not stop the refusal message, and the handlers never reject.
  const readAgain = async () => {
    try {
      await refresh();
    } catch (err) {
      console.warn('Failed to read the data again', err);
    }
  };

  const toggleRecord = async (recordId, val) => {
    const isOfRecord = k => k === `${recordId}` || k.startsWith(`${recordId}_`);
    // Filled inside the updater: it may run later than this call.
    let before;
    setFlags(prev => {
      before = Object.entries(prev).filter(([k]) => isOfRecord(k));
      const next = { ...prev, [recordId]: val };
      Object.keys(next).forEach(k => {
        if (k.startsWith(`${recordId}_`)) {
          delete next[k];
        }
      });
      return next;
    });

    const parts = listParts(recordId);
    if (parts) {
      const savedKeys = [];
      let refused = false;
      let firstError;
      for (const { lineId, partId } of parts) {
        try {
          await savePart(recordId, lineId, partId, val);
          savedKeys.push(`${recordId}_${lineId}_${partId}`);
        } catch (err) {
          console.warn('Failed to persist comp noRfpNeeded', err);
          if (!refused) {
            refused = true;
            firstError = err;
          }
        }
      }
      if (refused) {
        setFlags(prev => {
          const others = Object.entries(prev).filter(([k]) => !isOfRecord(k));
          const saved = savedKeys.map(k => [k, val]);
          return Object.fromEntries([...others, ...before, ...saved]);
        });
      }
      await readAgain();
      if (refused) {
        showError(firstError);
      }
    }
  };

  const toggleSingle = async (recordId, lineId, partId, val) => {
    const partKey = `${recordId}_${lineId}_${partId}`;
    let had;
    let old;
    setFlags(prev => {
      had = Object.hasOwn(prev, partKey);
      old = prev[partKey];
      return { ...prev, [partKey]: val };
    });

    try {
      await savePart(recordId, lineId, partId, val);
    } catch (err) {
      console.warn('Failed to persist single comp noRfpNeeded', err);
      setFlags(prev => {
        const next = { ...prev };
        if (had) {
          next[partKey] = old;
        } else {
          delete next[partKey];
        }
        return next;
      });
      await readAgain();
      showError(err);
      return;
    }
    await readAgain();
  };

  return { toggleRecord, toggleSingle };
}
