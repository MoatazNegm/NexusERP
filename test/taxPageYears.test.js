// the tax page names the years it filters: this year and the year before, not a fixed year
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const view = readFileSync(new URL('../components/TaxClearancesView.tsx', import.meta.url), 'utf8');
// the text of a period in the list, worked out as on the screen
const label = (period, language, year) => {
    const text = new RegExp(`<option value="${period}">\\{(.*)\\}</option>`).exec(view)[1];
    return new Function('language', 'Date', `return ${text}`)(language, class { getFullYear() { return year; } });
};

test('the periods of the tax page name the year they filter, in both languages', () => {
    for (const year of [2026, 2027, 2031]) {
        assert.equal(label('this_year', 'en', year), `This Year (${year})`);
        assert.equal(label('last_year', 'en', year), `Last Year (${year - 1})`);
        assert.equal(label('this_year', 'ar', year), `هذا العام (${year})`);
        assert.equal(label('last_year', 'ar', year), `العام السابق (${year - 1})`);
    }
});
