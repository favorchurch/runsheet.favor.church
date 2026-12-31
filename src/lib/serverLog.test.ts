import { describe, expect, it } from '@jest/globals';
import { redactRockUrl } from './serverLog';

const BASE = 'https://rock.example.test/api';

/** Builds a Rock URL the way rockFetch does: URLSearchParams, so quotes arrive as %27. */
function rockUrl(path: string, params: Record<string, string>): string {
  const searchParams = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) searchParams.append(key, value);
  return `${BASE}${path}?${searchParams.toString()}`;
}

describe('redactRockUrl: searched names in OData literals', () => {
  it('hides a name in $filter when the URL is built with URLSearchParams', () => {
    const redacted = redactRockUrl(rockUrl('/People', { $filter: "substringof('Jane',LastName)" }));

    expect(redacted).not.toContain('Jane');
    expect(redacted).toBe(`${BASE}/People?$filter=substringof('***',LastName)`);
  });

  it('hides a name whose quotes are written as %27 in a hand-built URL', () => {
    expect(redactRockUrl('/People?$filter=substringof(%27Jane%27%2CLastName)')).toBe(
      "/People?$filter=substringof('***',LastName)",
    );
  });

  it.each([
    ["O'Brien", "substringof('O''Brien',LastName)"],
    ['Zoé Ruiz', "substringof('Zoé Ruiz',LastName)"],
    ['Ana Núñez', "substringof('Ana Núñez',LastName)"],
    ['Ren & Kai', "substringof('Ren & Kai',LastName)"],
    ['A+B', "substringof('A+B',LastName)"],
  ])('hides the name %s', (_name, filter) => {
    expect(redactRockUrl(rockUrl('/People', { $filter: filter }))).toBe(
      `${BASE}/People?$filter=substringof('***',LastName)`,
    );
  });

  it('hides an apostrophe name written with doubled quotes in a raw URL', () => {
    const redacted = redactRockUrl("/People?$filter=LastName eq 'O''Brien'");

    expect(redacted).not.toContain('Brien');
    expect(redacted).toBe("/People?$filter=LastName eq '***'");
  });

  it('hides a quoted literal in the path', () => {
    expect(redactRockUrl('/People/%27Jane%27')).toBe("/People/'***'");
  });

  it('hides a name that was percent-encoded twice', () => {
    expect(redactRockUrl('/People?$filter=substringof(%2527Jane%2527)')).toBe(
      "/People?$filter=substringof('***')",
    );
  });

  it('hides a name that was percent-encoded too many times to decode', () => {
    expect(redactRockUrl('/People?$filter=%25252527Jane%25252527')).toBe('/People?$filter=***');
  });

  it('hides a value whose apostrophes do not pair up, even when a literal closes before a space', () => {
    const redacted = redactRockUrl("/People?$filter=substringof('O' Malley', Title)");

    expect(redacted).not.toContain('Malley');
    expect(redacted).toBe('/People?$filter=***');
  });

  it('hides a value that decodes to a control character, so it cannot forge a log line', () => {
    expect(redactRockUrl('/People?$filter=Id%20eq%201%0AWARN%20forged')).toBe('/People?$filter=***');
    expect(redactRockUrl('/People/%0Aforged')).toBe('***');
  });

  it('hides a name with an unescaped apostrophe, which breaks the quoting', () => {
    const redacted = redactRockUrl("/People?$filter=substringof('O'Brien', Title)");

    expect(redacted).not.toContain('Brien');
    expect(redacted).toBe('/People?$filter=***');
  });

  it('hides the whole value when a literal does not close cleanly', () => {
    const redacted = redactRockUrl("/People?$filter=substringof('Don't Can't', Title)");

    expect(redacted).not.toMatch(/Don|Can/);
    expect(redacted).toBe('/People?$filter=***');
  });
});

describe('redactRockUrl: broken quoting fails closed', () => {
  it('hides the whole value when a literal closes before a space and the apostrophes do not pair up', () => {
    expect(redactRockUrl("/People?$filter=substringof('O' Ma'lley', Title)")).toBe('/People?$filter=***');
  });

  it.each([
    ["substringof('O' and Ma'lley', Title)"],
    ["substringof('Ann' or Bo'b', Title)"],
    ["Name eq 'Ann' and 'Bo'"],
    ["Name eq 'Ann' and Bo'b'"],
  ])('hides the whole value of %s, where a keyword sits between stray apostrophes', (filter) => {
    expect(redactRockUrl(rockUrl('/People', { $filter: filter }))).toBe(BASE + '/People?$filter=***');
  });
});

describe('redactRockUrl: OData shapes the app sends', () => {
  it.each([
    ["Id eq 1 or Name eq 'Ann'", "Id eq 1 or Name eq '***'"],
    ["(Key eq 'Ann' or Key eq 'Bo')", "(Key eq '***' or Key eq '***')"],
    ["startswith(Name, 'Ann')", "startswith(Name, '***')"],
    ["Name eq 'Ann and Bo' and Active eq true", "Name eq '***' and Active eq true"],
    ["Guid eq guid'0f8fad5b-d9cb-469f-a165-70867728950e'", "Guid eq guid'***'"],
    ["OccurrenceDate eq datetime'2026-01-01T00:00:00'", "OccurrenceDate eq datetime'***'"],
    ["Value ne ''", "Value ne '***'"],
  ])('redacts the literals in %s and keeps the rest', (filter, expected) => {
    expect(redactRockUrl(rockUrl('/Things', { $filter: filter }))).toBe(BASE + '/Things?$filter=' + expected);
  });

  it('keeps a quoted key in parentheses in the path', () => {
    expect(redactRockUrl("/People('Ann')/Groups")).toBe("/People('***')/Groups");
  });
});

describe('redactRockUrl: plain parameters', () => {
  it('hides the value of a plain parameter that carries searched text', () => {
    expect(redactRockUrl(rockUrl('/People/Search', { name: 'Jane Roe' }))).toBe(
      `${BASE}/People/Search?name=***`,
    );
  });

  it('hides any new plain parameter by default, numeric ids included', () => {
    expect(redactRockUrl(rockUrl('/Attendances/Remove', { attendanceId: '42', firstName: 'Jane' }))).toBe(
      `${BASE}/Attendances/Remove?attendanceId=***&firstName=***`,
    );
  });
});

describe('redactRockUrl: what stays readable', () => {
  it('keeps the path, field names, operators, $select, $orderby, $top and loadAttributes', () => {
    expect(
      redactRockUrl(
        rockUrl('/ContentChannelItems', {
          $select: 'Id,Title',
          $orderby: 'Order desc',
          $top: '5',
          loadAttributes: 'simple',
        }),
      ),
    ).toBe(`${BASE}/ContentChannelItems?$select=Id,Title&$orderby=Order desc&$top=5&loadAttributes=simple`);
  });

  it('keeps unquoted numeric ids in $filter', () => {
    expect(redactRockUrl(rockUrl('/AttributeValues', { $filter: 'PersonId eq 12345 and Active eq true' }))).toBe(
      `${BASE}/AttributeValues?$filter=PersonId eq 12345 and Active eq true`,
    );
  });

  it('keeps the path of a URL with no query', () => {
    expect(redactRockUrl('/AttributeValues/5')).toBe('/AttributeValues/5');
  });
});

describe('redactRockUrl: cut-off and unusual URLs', () => {
  it.each([
    ["/People?$filter=substringof('Jan", '/People?$filter=***'],
    ['/People?$filter=substringof(%27Jan', '/People?$filter=***'],
    ['/People?$filter=substringof(%27Jan%2', '/People?$filter=***'],
    ["/People?$filter=substringof('Jan%C3", '/People?$filter=***'],
    ['/People?name=Ja%', '/People?name=***'],
    ['/People?=Jane', '/People?***'],
    ['/People?%', '/People?***'],
    ["/People?$filter=substringof('Ren & Kai',Name)", '/People?$filter=***&***'],
    ['/People?', '/People?'],
    ['/People?$filter=', '/People?$filter='],
  ])('does not throw and hides the name in %s', (input, expected) => {
    let redacted = '';
    expect(() => {
      redacted = redactRockUrl(input);
    }).not.toThrow();
    expect(redacted).not.toMatch(/Jan|Ren|Kai|Jane/);
    expect(redacted).toBe(expected);
  });
});
