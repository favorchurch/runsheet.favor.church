import React from 'react';
import path from 'path';
import {
  Document,
  Page,
  View,
  Text,
  StyleSheet,
  Font,
  renderToBuffer,
} from '@react-pdf/renderer';
import type { RunsheetExportModel, RunsheetExportRosterEntry } from './model';

let fontsInitialized = false;

// react-pdf falls back to the next family per glyph
const EXPORT_FONT_FAMILY = ['Noto Sans', 'Noto Sans KR'];

export function initializeExportFonts(): void {
  if (fontsInitialized) return;

  const regularFont = path.join(process.cwd(), 'public/fonts/NotoSans-Regular.ttf');
  const boldFont = path.join(process.cwd(), 'public/fonts/NotoSans-Bold.ttf');
  const krRegularFont = path.join(process.cwd(), 'public/fonts/NotoSansKR-Regular.ttf');
  const krBoldFont = path.join(process.cwd(), 'public/fonts/NotoSansKR-Bold.ttf');

  Font.register({
    family: 'Noto Sans',
    fonts: [
      { src: regularFont, fontWeight: 'normal' },
      { src: boldFont, fontWeight: 'bold' },
    ],
  });

  // Per-glyph fallback for Hangul / Hanja / kana (see EXPORT_FONT_FAMILY)
  Font.register({
    family: 'Noto Sans KR',
    fonts: [
      { src: krRegularFont, fontWeight: 'normal' },
      { src: krBoldFont, fontWeight: 'bold' },
    ],
  });

  // Hyphenation callback to wrap long unbroken strings / URLs without throwing
  Font.registerHyphenationCallback((word: string) => {
    if (word.length <= 16) return [word];
    const parts: string[] = [];
    for (let i = 0; i < word.length; i += 12) {
      parts.push(word.slice(i, i + 12));
    }
    return parts;
  });

  fontsInitialized = true;
}

const styles = StyleSheet.create({
  page: {
    fontFamily: EXPORT_FONT_FAMILY,
    fontSize: 8,
    paddingTop: 24,
    paddingBottom: 36,
    paddingHorizontal: 24,
    color: '#1e293b',
  },
  header: {
    marginBottom: 8,
  },
  titleBar: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    borderBottomWidth: 1.5,
    borderBottomColor: '#0f172a',
    paddingBottom: 5,
    marginBottom: 4,
  },
  title: {
    fontSize: 13,
    fontWeight: 'bold',
    color: '#0f172a',
  },
  meta: {
    fontSize: 8.5,
    color: '#475569',
  },
  scope: {
    fontSize: 9,
    fontWeight: 'bold',
    color: '#334155',
    marginBottom: 2,
  },
  subtitle: {
    fontSize: 8,
    color: '#64748b',
    marginBottom: 4,
  },
  table: {
    width: '100%',
  },
  tableHeaderRow: {
    flexDirection: 'row',
    backgroundColor: '#f1f5f9',
    borderTopWidth: 1,
    borderTopColor: '#cbd5e1',
    borderBottomWidth: 1,
    borderBottomColor: '#cbd5e1',
  },
  tableHeaderCell: {
    fontWeight: 'bold',
    fontSize: 7.5,
    color: '#334155',
    paddingVertical: 4,
    paddingHorizontal: 4,
    borderRightWidth: 0.5,
    borderRightColor: '#cbd5e1',
  },
  tableRow: {
    flexDirection: 'row',
    borderBottomWidth: 0.5,
    borderBottomColor: '#e2e8f0',
  },
  tableCell: {
    fontSize: 7.5,
    color: '#1e293b',
    paddingVertical: 3,
    paddingHorizontal: 4,
    borderRightWidth: 0.5,
    borderRightColor: '#e2e8f0',
  },
  sectionRow: {
    backgroundColor: '#f1f5f9',
    borderTopWidth: 1,
    borderTopColor: '#0f172a',
    borderBottomWidth: 0.5,
    borderBottomColor: '#cbd5e1',
    paddingVertical: 4,
    paddingHorizontal: 4,
  },
  sectionLine: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
  },
  sectionTitle: {
    flex: 1,
    fontSize: 10,
    fontWeight: 'bold',
    color: '#0f172a',
  },
  sectionSetTime: {
    fontSize: 8,
    color: '#475569',
    marginLeft: 8,
  },
  sectionNote: {
    fontSize: 7.5,
    color: '#334155',
    marginTop: 2,
  },
  roster: {
    marginBottom: 6,
  },
  rosterHeading: {
    fontSize: 9,
    fontWeight: 'bold',
    color: '#0f172a',
    marginBottom: 3,
  },
  rosterGroupLabel: {
    fontSize: 6.5,
    fontWeight: 'bold',
    color: '#475569',
    textTransform: 'uppercase',
    marginBottom: 2,
  },
  rosterGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginBottom: 4,
    marginHorizontal: -2,
  },
  rosterBox: {
    paddingVertical: 3,
    paddingHorizontal: 4,
    margin: 2,
    borderWidth: 0.5,
    borderColor: '#cbd5e1',
    borderRadius: 3,
  },
  rosterLabel: {
    fontSize: 6,
    fontWeight: 'bold',
    color: '#64748b',
    textTransform: 'uppercase',
  },
  rosterValue: {
    fontSize: 7.5,
    fontWeight: 'bold',
    color: '#0f172a',
    marginTop: 1,
  },
  rosterEmpty: {
    fontSize: 7,
    color: '#94a3b8',
    marginTop: 1,
  },
  footer: {
    position: 'absolute',
    bottom: 14,
    left: 24,
    right: 24,
    textAlign: 'center',
    fontSize: 7.5,
    color: '#94a3b8',
  },
});

/** Usable width inside the page padding (A4 landscape 842pt - 2 x 24pt). */
const CONTENT_WIDTH = 794;

function RosterGrid({ entries, perRow }: { entries: RunsheetExportRosterEntry[]; perRow: number }) {
  // Each box has 2pt margin on both sides; the grid's -2pt margins absorb the outer ones.
  const boxWidth = Math.floor((CONTENT_WIDTH + 4) / perRow) - 5;
  return (
    <View style={styles.rosterGrid}>
      {entries.map((entry) => (
        <View key={entry.label} wrap={false} style={[styles.rosterBox, { width: boxWidth }]}>
          <Text style={styles.rosterLabel}>{entry.label}</Text>
          {entry.value ? (
            <Text wrap style={styles.rosterValue}>{entry.value}</Text>
          ) : (
            <Text style={styles.rosterEmpty}>–</Text>
          )}
        </View>
      ))}
    </View>
  );
}

/** The lines a section heading, title and notes, may be kept whole at. One with more has to break across pages. */
const UNBROKEN_HEADING_LINES = 30;

/** A section heading across the table: its title and set time, then its people and notes. */
function SectionHeading({ title, setTime, notes, wholeLines }: { title: string; setTime: string; notes: string; wholeLines: number }) {
  // Its set time takes up to a fifth of the title's line.
  const lines = Math.ceil((mostHeight(title, CONTENT_WIDTH * 0.8, 10) + mostHeight(notes, CONTENT_WIDTH, 7.5) + 12) / CELL_LINE);
  return (
    // Stays whole, and keeps room for the first row under it, so it is not left at the foot of a page.
    <View wrap={lines > Math.min(UNBROKEN_HEADING_LINES, wholeLines)} minPresenceAhead={30} style={styles.sectionRow}>
      <View style={styles.sectionLine}>
        <Text style={styles.sectionTitle}>{title}</Text>
        {setTime ? <Text style={styles.sectionSetTime}>{setTime}</Text> : null}
      </View>
      {notes ? <Text style={styles.sectionNote}>{notes}</Text> : null}
    </View>
  );
}

/**
 * How many lines a row may be counted at and still be kept whole, of about 45 on a page with a usual header. A row
 * kept whole that is taller than the space under the page's header makes react-pdf add pages without end, so lines
 * are never counted low, and a tall header lowers this (`wholeRowLines`).
 */
const WHOLE_ROW_LINES = 32;
/** A line of a cell, and the page between its top and bottom padding. */
const CELL_LINE = 10.3;
const PAGE_ROOM = 595.28 - 24 - 36;
/** Noto Sans: a line is 1.37 times the letter size. */
const LINE_RATIO = 1.37;
const CELL_PADDING = 8;
/** The hyphenation callback above cuts words longer than 16 letters into parts of 12. */
const LONG_WORD = 16;
const WORD_PART = 12;

/** The widest a letter of its kind is in Noto Sans at the cells' 7.5pt. Anything not listed counts as a full square. */
function letterWidth(char: string): number {
  if (char === ' ') return 2;
  if (/[a-ln-vx-z.,:;'"!?()/-]/.test(char)) return 4.7;
  if (/[A-LN-VX-Z0-9]/.test(char)) return 5.9;
  return 7.5;
}
const textWidth = (text: string) => [...text].reduce((sum, char) => sum + letterWidth(char), 0);

/** The most lines the text can take in a cell this wide. */
function mostLines(text: string, width: number): number {
  const room = Math.max(1, width - CELL_PADDING);
  let lines = 0;
  for (const line of text.split('\n')) {
    lines += 1;
    let used = 0;
    for (const word of line.split(' ')) {
      const parts = word.length > LONG_WORD ? (word.match(new RegExp(`.{1,${WORD_PART}}`, 'gu')) ?? [word]) : [word];
      parts.forEach((part, i) => {
        const size = textWidth(part) + (i === 0 && used > 0 ? letterWidth(' ') : 0) + (i < parts.length - 1 ? letterWidth('-') : 0);
        if (used > 0 && used + size > room) {
          lines += 1;
          used = 0;
        }
        used += size;
        // One part wider than the cell: count it as if it broke anywhere.
        while (used > room) {
          lines += 1;
          used -= room;
        }
      });
    }
  }
  return lines;
}

/** The most height a text of another size can take in `width`. Bold letters are a little wider. */
function mostHeight(text: string, width: number, fontSize: number): number {
  if (!text) return 0;
  return mostLines(text, (width * 7.5) / (fontSize * 1.1)) * fontSize * LINE_RATIO;
}

/** The lines a row may be kept whole at, given what repeats at the top of every page of this export. */
function wholeRowLines(model: RunsheetExportModel, meta: string, columns: { name: string; width: number }[]): number {
  // The title and the meta line share one line and may each be squeezed to half of it.
  const titleBar = Math.max(mostHeight(model.title || model.name || 'Runsheet', CONTENT_WIDTH / 2, 13), mostHeight(meta, CONTENT_WIDTH / 2, 8.5)) + 10.5;
  const header = titleBar + mostHeight(model.scope, CONTENT_WIDTH, 9) + 2 + mostHeight(model.subtitle, CONTENT_WIDTH, 8) + 4 + 8;
  const headings = Math.max(CELL_LINE, ...columns.map(({ name, width }) => mostHeight(name, width, 7.5))) + 10;
  return Math.min(WHOLE_ROW_LINES, Math.floor((PAGE_ROOM - header - headings - 8) / CELL_LINE));
}

interface RunsheetPdfDocumentProps {
  model: RunsheetExportModel;
}

export function RunsheetPdfDocument({ model }: RunsheetPdfDocumentProps): React.JSX.Element {
  // Compute column widths to fit A4 landscape (available printable width ~793 pt)
  const startWidth = 65;
  const durationWidth = 55;
  const dynamicCols = model.columns.filter(
    (c) => c.key !== 'start' && c.key !== 'duration' && c.key !== 'activityTitle',
  );
  const missingViewColumn = dynamicCols.length === 0 && / view: this service has no .+ column\)$/.test(model.scope);
  const activityWidth = missingViewColumn ? CONTENT_WIDTH - startWidth - durationWidth : 140;
  const remainingWidth = Math.max(200, 793 - (startWidth + durationWidth + activityWidth));
  const dynamicColWidth = dynamicCols.length > 0 ? remainingWidth / dynamicCols.length : remainingWidth;

  const metaParts: string[] = [];
  if (model.campus) metaParts.push(model.campus);
  if (model.date) metaParts.push(model.date);
  if (model.time) metaParts.push(model.time);
  if (model.totalDuration) metaParts.push(`Total: ${model.totalDuration}`);
  const metaString = metaParts.join(' • ');
  const wholeLines = wholeRowLines(model, metaString, dynamicCols.map((col) => ({ name: col.name, width: dynamicColWidth })));

  return (
    <Document title={model.name || 'Runsheet'}>
      <Page size="A4" orientation="landscape" style={styles.page}>
        {/* Repeating header */}
        <View fixed style={styles.header}>
          <View style={styles.titleBar}>
            <Text wrap style={styles.title}>
              {model.title || model.name || 'Runsheet'}
            </Text>
            {metaString ? <Text wrap style={styles.meta}>{metaString}</Text> : null}
          </View>
          {model.scope ? (
            <Text wrap style={styles.scope}>
              {model.scope}
            </Text>
          ) : null}
          {model.subtitle ? (
            <Text wrap style={styles.subtitle}>
              {model.subtitle}
            </Text>
          ) : null}

        </View>

        {/* Event Team Roster (first page only) */}
        {model.roster ? (
          <View style={styles.roster} wrap={false}>
            <Text style={styles.rosterHeading}>Event Team Roster</Text>
            <Text style={styles.rosterGroupLabel}>Service Roles</Text>
            <RosterGrid entries={model.roster.serviceRoles} perRow={5} />
            <Text style={styles.rosterGroupLabel}>Platform Roles</Text>
            <RosterGrid entries={model.roster.platformRoles} perRow={6} />
          </View>
        ) : null}

        {/* Table column headers (repeat on every page) */}
        <View fixed style={styles.tableHeaderRow}>
          <Text wrap style={[styles.tableHeaderCell, { width: startWidth }]}>
            Start
          </Text>
          <Text wrap style={[styles.tableHeaderCell, { width: durationWidth }]}>
            Duration
          </Text>
          <Text wrap style={[styles.tableHeaderCell, { width: activityWidth }]}>
            Activity Title
          </Text>
          {dynamicCols.map((col) => (
            <Text
              key={col.key}
              wrap
              style={[styles.tableHeaderCell, { width: dynamicColWidth }]}
            >
              {col.name}
            </Text>
          ))}
        </View>

        {/* Table Rows */}
        <View style={styles.table}>
          {model.rows.map((row, idx) => {
            if (row.section) {
              return (
                <SectionHeading
                  key={row.id || idx}
                  title={row.activityTitle}
                  setTime={row.section.setTime}
                  wholeLines={wholeLines}
                  notes={dynamicCols.filter((col) => row.values[col.key]).map((col) => `${col.name}: ${row.values[col.key]}`).join('  ·  ')}
                />
              );
            }
            // An activity moves to the next page whole (issue 522). One that may be too long for a page breaks, and
            // its start, duration and title ("fixed") print again on each page it goes on to.
            const breaks =
              Math.max(
                mostLines(row.activityTitle, activityWidth),
                ...dynamicCols.map((col) => mostLines(row.values[col.key] || '', dynamicColWidth)),
              ) > wholeLines;
            return (
            <View key={row.id || idx} wrap={breaks} style={styles.tableRow}>
              <Text fixed={breaks} wrap style={[styles.tableCell, { width: startWidth }]}>
                {row.start}
              </Text>
              <Text fixed={breaks} wrap style={[styles.tableCell, { width: durationWidth }]}>
                {row.duration}
              </Text>
              <Text fixed={breaks} wrap style={[styles.tableCell, { width: activityWidth }]}>
                {row.activityTitle}
              </Text>
              {dynamicCols.map((col) => (
                <Text
                  key={col.key}
                  wrap
                  style={[styles.tableCell, { width: dynamicColWidth }]}
                >
                  {row.values[col.key] || ''}
                </Text>
              ))}
            </View>
            );
          })}
        </View>

        {/* Page numbers in footer */}
        <Text
          fixed
          style={styles.footer}
          render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`}
        />
      </Page>
    </Document>
  );
}

/**
 * Renders a RunsheetExportModel into a PDF buffer.
 */
export async function renderRunsheetPdf(model: RunsheetExportModel): Promise<Buffer> {
  initializeExportFonts();
  return await renderToBuffer(<RunsheetPdfDocument model={model} />);
}
