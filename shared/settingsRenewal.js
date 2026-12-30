// t206: encrypts the stored secrets of every store again under SETTINGS_KEY. A run that stopped half-way is finished by the next.
export const renewAll = ({ names, read, write, vault }) => {
  const report = { done: [], unchanged: [], failed: [], unreadable: [] };
  for (const name of names) {
    try {
      const data = read(name);
      const settings = data?.settings;
      const fields = new Set();
      let renewed = 0;
      const renew = (record) => {
        if (!record) return record;
        const result = vault.renewSettings(record);
        result.unreadable.forEach((field) => fields.add(field));
        renewed += result.renewed;
        return result.renewed ? result.settings : record;
      };
      const next = Array.isArray(settings) ? settings.map(renew) : renew(settings);
      if (fields.size) report.unreadable.push({ name, fields: [...fields] });
      if (!renewed) report.unchanged.push(name);
      else if (write(name, { ...data, settings: next }) === true) report.done.push(name);
      else report.failed.push(name);
    } catch {
      // the text of the error may hold stored values: only the name is kept
      report.failed.push(name);
    }
  }
  return report;
};
