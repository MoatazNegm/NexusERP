// The settings fields that are stored encrypted (client answers and backups read the same list).
export const SENSITIVE_PATHS = [
    ['geminiConfig', 'apiKey'],
    ['openaiConfig', 'apiKey'],
    ['claudeConfig', 'apiKey'],
    ['emailConfig', 'password'],
    ['googleDriveConfig', 'clientSecret'],
    ['googleDriveConfig', 'refreshToken'],
    ['localStorageConfig', 'secretKey'],
    ['dropboxConfig', 'appSecret'],
    ['dropboxConfig', 'refreshToken']
];
const TOP_FIELDS = ['tursoAuthToken'];

// A copy of the settings; fn(value, name) replaces every field of the two lists that holds something.
// name: 'emailConfig.password', or 'tursoAuthToken' for a top field.
export const mapFields = (settings, fn) => {
    if (!settings) return settings;
    const copy = JSON.parse(JSON.stringify(settings));
    SENSITIVE_PATHS.forEach(([parent, key]) => {
        if (copy[parent] && copy[parent][key]) copy[parent][key] = fn(copy[parent][key], `${parent}.${key}`);
    });
    TOP_FIELDS.forEach((key) => {
        if (copy[key]) copy[key] = fn(copy[key], key);
    });
    return copy;
};
