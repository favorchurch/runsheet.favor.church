# Contrast of the apply line and sheet

WCAG contrast ratio of each text against what is painted behind it, as measured by `tests/apply-308/apply.spec.ts`
("contrast in both looks") at 1440x900. Chromium and WebKit measure the same figures. The floor is 4.5:1.

| Text | Selector | Scene | Green | Classic |
|---|---|---|---|---|
| Line words | `.v3-ap-line p` | timeline | 13.89 | 16.25 |
| Review | `.v3-ap-rev` | timeline | 5.41 | 16.25 |
| Note: "It will be replaced" | `.v3-ap-warn` | long, failed | 5.76 | 6.63 |
| Note: missing, already matches | `.v3-act-check-hint > span:not([class])` | long | 6.83 | 8.65 |
| Note: added activities | `.v3-ap-added` | long | 6.83 | 8.65 |
| Note: part applied | `.v3-ap-left` | failed | 15.69 | 18.39 |
| Field name | `.v3-ap-f` | long | 6.83 | 8.65 |
| Old value, struck through | `.v3-ap-val del` | long | 6.83 | 8.65 |
| Live and Ended | `.v3-ap-ph` | phases | 5.76 and 6.83 | 6.62 and 8.65 |
| Left reason | `.v3-ap-bad` | failed | 6.01 | 6.91 |

## Lowest value of each

| | Green | Classic |
|---|---|---|
| Line words | 13.89 | 16.25 |
| Review | 5.41 | 16.25 |
| Notes | 5.76 | 6.63 |
| Left reason | 6.01 | 6.91 |

"Notes" is the lowest of the four note rows. Field names, old values and the Live and Ended words are no lower than
5.76 in Green and 6.62 in Classic.
