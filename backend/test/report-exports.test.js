const test = require('node:test');
const assert = require('node:assert/strict');

test('CSV export quotes delimiters and neutralizes spreadsheet formulas', async () => {
  const { buildCsv } = await import('../../frontend/src/csv-export.js');

  assert.equal(
    buildCsv(
      ['Product', 'Sales'],
      [['Bolt, zinc "A"', '=HYPERLINK("https://example.test")']]
    ),
    '"Product","Sales"\r\n"Bolt, zinc ""A""","\'=HYPERLINK(""https://example.test"")"'
  );
});
