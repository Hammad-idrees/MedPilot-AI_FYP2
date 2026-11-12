# Fonts for the printable documents

The prescription and the consultation note are PDFs. PDF's built-in fonts only cover Latin-1, so names and notes in Urdu, Arabic,
Greek, Cyrillic or Latin Extended used to print as `?`. These fonts fix that. `utils/pdfLayout.js` registers them and uses them
only for the text that needs them, so a document in plain Latin text is unchanged and carries no embedded font.

| File | Used for | Bytes | SHA-256 |
|---|---|---|---|
| `NotoNaskhArabic-Regular.ttf` | Arabic script (Urdu, Arabic, Persian, Pashto, Sindhi) | 291980 | `c9a039ce48a477243c1eb7d561b13de115cfd651d8a83fa42e2f4d63c2e11b00` |
| `NotoNaskhArabic-Bold.ttf` | the same, in bold labels | 325232 | `d328b92b6bb762fd61d6438dddb7b00dd0663115afb292a358101808efe117b2` |
| `NotoSans-Regular.ttf` | Latin Extended, Greek and Cyrillic | 825628 | `f5f552c8c5edb61fe6efb824baf4d4de47b1a8689ab4925ff43f7bd6a4ebece5` |
| `NotoSans-Bold.ttf` | the same, in bold labels | 838072 | `3a08a47daa00cade516425c15c57615aef2fd418ec9811a7b9f465088f92cc05` |
| `OFL-NotoNaskhArabic.txt`, `OFL-NotoSans.txt` | the licence texts | | |

**Source:** the Noto Project, `https://github.com/notofonts/notofonts.github.io` (`fonts/NotoSans/full/ttf/` and
`fonts/NotoNaskhArabic/full/ttf/`), downloaded 2026-10-03. Licence texts from `https://github.com/notofonts/latin-greek-cyrillic`
and `https://github.com/notofonts/arabic`. **Licence:** SIL Open Font License 1.1, which allows bundling and embedding in documents.
Keep the two licence files next to the fonts. `tests/pdfFonts.test.js` checks the files against the checksums above, so a replaced
or corrupted font fails the build.

**Not covered:** Devanagari, Chinese, Japanese, Korean and other scripts still print as `?` (see `safe()` in `utils/pdfLayout.js`).
Urdu is drawn in Naskh; the Nastaliq style many Urdu readers prefer would need `Noto Nastaliq Urdu` and a taller line height.
