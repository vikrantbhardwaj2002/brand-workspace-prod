/**
 * ============================================================================
 *  TIMELINE GANTT CHART — Google Apps Script (Gantt only)
 * ============================================================================
 *  Reads  : "Daily Tracker"
 *  Writes : "Timeline"  (one row per video, one square per day)
 *
 *  E  Editing            Edit started date        → First draft shared date
 *  R  Revision (Editor)  Feedback date N          → Changes shared date N
 *  A  Approval Team      First draft / Changes shared date → next Feedback date
 *  D  Delivered          Final delivery date
 *  Unfinished phases run up to today. Overlaps: D > E > R > A.
 *
 *  WHAT IT CHANGES ON "Timeline" — nothing else, ever:
 *    - READS your dates in row 3 (D3, E3, …). Rows 1–3 are never written.
 *    - From row 4 down: adds / updates / clears TEXT (video, editor, total days, E/R/A/D)
 *      and the FILL + LETTER COLOUR of the day squares.
 *    - Adds rows at the bottom only if there are more videos than rows (never deletes any).
 *    Widths, heights, fonts, borders, border colours, legend and header are yours.
 *    A square goes under the column whose row-3 date matches: editing starts 23 Jan →
 *    the "E" lands under 23-Jan. Days outside your header dates are not shown.
 *
 *  Refreshes on: EVERY change in Daily Tracker — typing, pasting, clearing,
 *  inserting or deleting rows — plus opening the sheet and every morning.
 *  Run once: menu "Timeline → Turn on automatic updates (run once)".
 *  A deleted Daily Tracker row disappears from the Timeline.
 * ============================================================================
 */


// ── Configuration ───────────────────────────────────────────────────────────

const DAILY_TRACKER_SHEET_NAME = 'Daily Tracker';
const TIMELINE_SHEET_NAME = 'Timeline';

/**
 * Column numbers in Daily Tracker (A = 1, B = 2, …).
 * If you move columns again, only change the numbers here.
 */
const DAILY_TRACKER_COLUMN = {
  TITLE: 2,                    // B
  EDITOR: 3,                   // C
  FINAL_DELIVERY_DATE: 5,      // E
  EDIT_STARTED_DATE: 7,        // G
  FIRST_DRAFT_SHARED_DATE: 8,  // H
  FIRST_FEEDBACK_DATE: 10,     // J  (K = changes shared 1, L = feedback 2, M = changes shared 2, … AC = changes shared 10)
};
const MAXIMUM_FEEDBACK_ROUNDS = 10;

const TIMELINE_LAYOUT = {
  HEADER_DATE_ROW: 3,          // YOUR dates (D3, E3, …) — read only, never written
  FIRST_VIDEO_ROW: 4,
  DETAIL_COLUMN_COUNT: 3,      // A Video, B Editor, C Total days
  FIRST_DAY_COLUMN: 4,         // D
};

const PHASE_STYLES = [
  { code: 'E', label: 'Editing',           background: '#5B8DEF', textColor: '#FFFFFF' },
  { code: 'R', label: 'Revision (Editor)', background: '#F2A541', textColor: '#4A2B00' },
  { code: 'A', label: 'Approval Team',     background: '#A78BDA', textColor: '#FFFFFF' },
  { code: 'D', label: 'Delivered',         background: '#2FA36B', textColor: '#FFFFFF' },
];
const PHASE_STYLE_BY_CODE = {};
PHASE_STYLES.forEach(function (phaseStyle) { PHASE_STYLE_BY_CODE[phaseStyle.code] = phaseStyle; });

const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000;


// ── Triggers and menu ───────────────────────────────────────────────────────

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('Timeline')
    .addItem('Turn on automatic updates (run once)', 'installAutomaticUpdateTriggers')
    .addItem('Refresh timeline now', 'rebuildTimelineSafely')
    .addToUi();
  rebuildTimelineSafely();
}

/**
 * Runs on EVERY change in the spreadsheet: typing, pasting, clearing,
 * inserting rows, deleting rows, sorting. (A simple onEdit cannot see
 * row deletions — that is why this "on change" trigger is used.)
 * Only changes made while on the Daily Tracker tab rebuild the chart.
 */
function rebuildTimelineWhenDailyTrackerChanges(changeEvent) {
  if (changeEvent && changeEvent.changeType === 'FORMAT') return; // colour/font changes do not affect the chart

  const changedSheetName = changeEvent && changeEvent.source
    ? changeEvent.source.getActiveSheet().getName()
    : DAILY_TRACKER_SHEET_NAME;
  if (changedSheetName !== DAILY_TRACKER_SHEET_NAME) return;

  rebuildTimelineSafely();
}

/**
 * One-time setup: turns on
 *   1. the "on change" trigger (every edit, row insert and row delete in Daily Tracker), and
 *   2. a daily refresh at ~6 AM (keeps unfinished phases growing up to today).
 * Safe to run again — old copies are removed first.
 */
function installAutomaticUpdateTriggers() {
  const handlerFunctionNames = ['rebuildTimelineWhenDailyTrackerChanges', 'rebuildTimelineSafely'];
  ScriptApp.getProjectTriggers()
    .filter(function (trigger) { return handlerFunctionNames.indexOf(trigger.getHandlerFunction()) !== -1; })
    .forEach(function (trigger) { ScriptApp.deleteTrigger(trigger); });

  ScriptApp.newTrigger('rebuildTimelineWhenDailyTrackerChanges')
    .forSpreadsheet(SpreadsheetApp.getActive())
    .onChange()
    .create();
  ScriptApp.newTrigger('rebuildTimelineSafely').timeBased().everyDays(1).atHour(6).create();

  rebuildTimelineSafely();
  SpreadsheetApp.getActive().toast(
    'Timeline now updates on every change in Daily Tracker (including deleted rows) and every morning.',
    'Automatic updates on', 6
  );
}

/** Holds a lock so two quick edits never draw the chart at the same time. */
function rebuildTimelineSafely() {
  const documentLock = LockService.getDocumentLock();
  if (!documentLock.tryLock(20000)) return;
  try {
    rebuildTimelineGanttChart();
  } finally {
    documentLock.releaseLock();
  }
}


// ── Main build ──────────────────────────────────────────────────────────────

function rebuildTimelineGanttChart() {
  const spreadsheet = SpreadsheetApp.getActive();
  const timeZone = spreadsheet.getSpreadsheetTimeZone();
  const todayDayNumber = convertDateToDayNumber(new Date(), timeZone);

  const dailyTrackerSheet = spreadsheet.getSheetByName(DAILY_TRACKER_SHEET_NAME);
  const timelineSheet = spreadsheet.getSheetByName(TIMELINE_SHEET_NAME);

  const headerDayNumbers = readTimelineHeaderDates(timelineSheet, timeZone);
  if (headerDayNumbers.length === 0) {
    spreadsheet.toast('Put your dates in Timeline row 3 (from column D) so the chart knows where each day is.', 'No dates found', 8);
    return;
  }

  const videos = readVideosFromDailyTracker(dailyTrackerSheet, timeZone);

  makeRoomForVideoRows(timelineSheet, videos.length);
  clearPreviousChart(timelineSheet, headerDayNumbers.length);
  writeVideoLanes(timelineSheet, videos, headerDayNumbers, todayDayNumber);
}


// ── Reading Daily Tracker ───────────────────────────────────────────────────

/** Finds the first video row: the row right below the one whose column B says "Title". */
function findDailyTrackerFirstVideoRow(dailyTrackerSheet) {
  const topTitleCells = dailyTrackerSheet.getRange(1, DAILY_TRACKER_COLUMN.TITLE, 6, 1).getValues();
  for (let rowIndex = 0; rowIndex < topTitleCells.length; rowIndex++) {
    if (String(topTitleCells[rowIndex][0]).trim().toLowerCase() === 'title') return rowIndex + 2;
  }
  return 3;
}

/** The right-most column the script needs, so the read covers every column above wherever they sit. */
function findLastDailyTrackerColumnToRead() {
  const lastChangesSharedColumn = DAILY_TRACKER_COLUMN.FIRST_FEEDBACK_DATE + MAXIMUM_FEEDBACK_ROUNDS * 2 - 1;
  return Math.max(
    DAILY_TRACKER_COLUMN.TITLE,
    DAILY_TRACKER_COLUMN.EDITOR,
    DAILY_TRACKER_COLUMN.FINAL_DELIVERY_DATE,
    DAILY_TRACKER_COLUMN.EDIT_STARTED_DATE,
    DAILY_TRACKER_COLUMN.FIRST_DRAFT_SHARED_DATE,
    lastChangesSharedColumn
  );
}

/** Reads every video that has a title. Dates become whole "day numbers" for easy comparison. */
function readVideosFromDailyTracker(dailyTrackerSheet, timeZone) {
  const firstVideoRow = findDailyTrackerFirstVideoRow(dailyTrackerSheet);
  const lastFilledRow = dailyTrackerSheet.getLastRow();
  if (lastFilledRow < firstVideoRow) return [];

  const trackerRows = dailyTrackerSheet
    .getRange(firstVideoRow, 1, lastFilledRow - firstVideoRow + 1, findLastDailyTrackerColumnToRead())
    .getValues();

  return trackerRows
    .filter(function (trackerRow) { return String(trackerRow[DAILY_TRACKER_COLUMN.TITLE - 1]).trim() !== ''; })
    .map(function (trackerRow) {
      const readDay = function (columnNumber) { return convertDateToDayNumber(trackerRow[columnNumber - 1], timeZone); };

      const feedbackDayNumbers = [];
      const changesSharedDayNumbers = [];
      for (let roundIndex = 0; roundIndex < MAXIMUM_FEEDBACK_ROUNDS; roundIndex++) {
        const feedbackColumn = DAILY_TRACKER_COLUMN.FIRST_FEEDBACK_DATE + roundIndex * 2;
        feedbackDayNumbers.push(readDay(feedbackColumn));
        changesSharedDayNumbers.push(readDay(feedbackColumn + 1));
      }

      return {
        title: String(trackerRow[DAILY_TRACKER_COLUMN.TITLE - 1]).trim(),
        editorName: String(trackerRow[DAILY_TRACKER_COLUMN.EDITOR - 1]).trim(),
        editStartedDayNumber: readDay(DAILY_TRACKER_COLUMN.EDIT_STARTED_DATE),
        firstDraftSharedDayNumber: readDay(DAILY_TRACKER_COLUMN.FIRST_DRAFT_SHARED_DATE),
        feedbackDayNumbers: feedbackDayNumbers,
        changesSharedDayNumbers: changesSharedDayNumbers,
        finalDeliveryDayNumber: readDay(DAILY_TRACKER_COLUMN.FINAL_DELIVERY_DATE),
      };
    });
}


// ── Phase logic ─────────────────────────────────────────────────────────────

/**
 * Lists the phase windows of one video in priority order (Editing, Revision, Approval).
 * Each window runs from startDayNumber up to (not including) endDayNumberExclusive.
 */
function buildPhaseWindowsForVideo(video, todayDayNumber) {
  if (video.editStartedDayNumber === null) return [];

  const stillOpenEndDayNumber =
    video.finalDeliveryDayNumber !== null ? video.finalDeliveryDayNumber : todayDayNumber + 1;
  const endDayOrStillOpen = function (endDayNumber) {
    return endDayNumber !== null ? endDayNumber : stillOpenEndDayNumber;
  };
  const phaseWindows = [];
  const addPhaseWindow = function (code, startDayNumber, endDayNumber) {
    if (startDayNumber !== null) {
      phaseWindows.push({ code: code, startDayNumber: startDayNumber, endDayNumberExclusive: endDayOrStillOpen(endDayNumber) });
    }
  };

  addPhaseWindow('E', video.editStartedDayNumber, video.firstDraftSharedDayNumber);

  for (let roundIndex = 0; roundIndex < MAXIMUM_FEEDBACK_ROUNDS; roundIndex++) {
    addPhaseWindow('R', video.feedbackDayNumbers[roundIndex], video.changesSharedDayNumbers[roundIndex]);
  }

  addPhaseWindow('A', video.firstDraftSharedDayNumber, video.feedbackDayNumbers[0]);
  for (let roundIndex = 0; roundIndex < MAXIMUM_FEEDBACK_ROUNDS; roundIndex++) {
    const nextFeedbackDayNumber = roundIndex + 1 < MAXIMUM_FEEDBACK_ROUNDS ? video.feedbackDayNumbers[roundIndex + 1] : null;
    addPhaseWindow('A', video.changesSharedDayNumbers[roundIndex], nextFeedbackDayNumber);
  }

  return phaseWindows;
}

/** Returns 'D', 'E', 'R', 'A' or '' for one video on one day. */
function findPhaseCodeForDay(video, phaseWindows, dayNumber) {
  if (video.editStartedDayNumber === null) return '';
  if (video.finalDeliveryDayNumber === dayNumber) return 'D';
  const matchingWindow = phaseWindows.find(function (phaseWindow) {
    return dayNumber >= phaseWindow.startDayNumber && dayNumber < phaseWindow.endDayNumberExclusive;
  });
  return matchingWindow ? matchingWindow.code : '';
}



// ── Reading the Timeline header (your dates in row 3 — never changed) ───────

/**
 * Reads row 3 from column D to the right and returns one day number per column
 * (null where a cell is empty or not a date). The list stops at the last date in the row.
 * Example: D3 = 23-Jan → the first entry is the day number of 23 Jan.
 */
function readTimelineHeaderDates(timelineSheet, timeZone) {
  const dayColumnCount = timelineSheet.getLastColumn() - TIMELINE_LAYOUT.FIRST_DAY_COLUMN + 1;
  if (dayColumnCount < 1) return [];

  const headerDayNumbers = timelineSheet
    .getRange(TIMELINE_LAYOUT.HEADER_DATE_ROW, TIMELINE_LAYOUT.FIRST_DAY_COLUMN, 1, dayColumnCount)
    .getValues()[0]
    .map(function (headerCell) { return convertDateToDayNumber(headerCell, timeZone); });

  while (headerDayNumbers.length > 0 && headerDayNumbers[headerDayNumbers.length - 1] === null) {
    headerDayNumbers.pop();
  }
  return headerDayNumbers;
}


// ── Writing the chart (only text and colours, from row 4 down) ──────────────

/** Adds rows at the bottom only if there are more videos than rows. Never deletes anything. */
function makeRoomForVideoRows(timelineSheet, numberOfVideos) {
  const neededRowCount = TIMELINE_LAYOUT.FIRST_VIDEO_ROW - 1 + Math.max(numberOfVideos, 1);
  if (timelineSheet.getMaxRows() < neededRowCount) {
    timelineSheet.insertRowsAfter(timelineSheet.getMaxRows(), neededRowCount - timelineSheet.getMaxRows());
  }
}

/**
 * Empties last run's chart from row 4 down: text in A–C and the day columns,
 * and the fill colour of the day columns. Rows 1–3, borders, fonts and widths are not touched.
 */
function clearPreviousChart(timelineSheet, dayColumnCount) {
  const videoRowCount = timelineSheet.getMaxRows() - TIMELINE_LAYOUT.FIRST_VIDEO_ROW + 1;
  if (videoRowCount < 1) return;

  timelineSheet.getRange(TIMELINE_LAYOUT.FIRST_VIDEO_ROW, 1, videoRowCount, TIMELINE_LAYOUT.DETAIL_COLUMN_COUNT + dayColumnCount)
    .clearContent();
  timelineSheet.getRange(TIMELINE_LAYOUT.FIRST_VIDEO_ROW, TIMELINE_LAYOUT.FIRST_DAY_COLUMN, videoRowCount, dayColumnCount)
    .setBackground(null);
}

/**
 * Rows 4+: one lane per video. For every column it looks at that column's header date
 * and writes the phase letter + phase colours that match that date.
 * Example: editing starts 23 Jan → the "E" square lands under the 23-Jan column.
 */
function writeVideoLanes(timelineSheet, videos, headerDayNumbers, todayDayNumber) {
  const firstVideoRow = TIMELINE_LAYOUT.FIRST_VIDEO_ROW;

  if (videos.length === 0) {
    timelineSheet.getRange(firstVideoRow, 1).setValue('No videos yet — add a title in "' + DAILY_TRACKER_SHEET_NAME + '".');
    return;
  }

  const videoDetailRows = [];
  const laneCodeRows = [];
  const laneBackgroundRows = [];
  const laneTextColorRows = [];

  videos.forEach(function (video) {
    const totalTurnaroundDays = video.editStartedDayNumber === null
      ? ''
      : (video.finalDeliveryDayNumber !== null ? video.finalDeliveryDayNumber : todayDayNumber) - video.editStartedDayNumber;
    videoDetailRows.push([video.title, video.editorName, totalTurnaroundDays]);

    const phaseWindows = buildPhaseWindowsForVideo(video, todayDayNumber);
    const laneCodes = [];
    const laneBackgrounds = [];
    const laneTextColors = [];

    headerDayNumbers.forEach(function (headerDayNumber) {
      if (headerDayNumber === null) {                 // column without a date → leave it blank
        laneCodes.push('');
        laneBackgrounds.push(null);
        laneTextColors.push(null);
        return;
      }
      const phaseCode = findPhaseCodeForDay(video, phaseWindows, headerDayNumber);
      const phaseStyle = PHASE_STYLE_BY_CODE[phaseCode];

      laneCodes.push(phaseCode);
      laneBackgrounds.push(phaseStyle ? phaseStyle.background : null);   // empty day → no colour
      laneTextColors.push(phaseStyle ? phaseStyle.textColor : null);
    });

    laneCodeRows.push(laneCodes);
    laneBackgroundRows.push(laneBackgrounds);
    laneTextColorRows.push(laneTextColors);
  });

  timelineSheet.getRange(firstVideoRow, 1, videos.length, TIMELINE_LAYOUT.DETAIL_COLUMN_COUNT)
    .setValues(videoDetailRows);

  timelineSheet.getRange(firstVideoRow, TIMELINE_LAYOUT.FIRST_DAY_COLUMN, videos.length, headerDayNumbers.length)
    .setValues(laneCodeRows)
    .setBackgrounds(laneBackgroundRows)
    .setFontColors(laneTextColorRows);
}


// ── Helpers ─────────────────────────────────────────────────────────────────

/** Sheet date → whole days since 1970-01-01 in the sheet's time zone. Anything else → null. */
function convertDateToDayNumber(cellValue, timeZone) {
  if (!(cellValue instanceof Date) || isNaN(cellValue.getTime())) return null;
  const dateParts = Utilities.formatDate(cellValue, timeZone, 'yyyy-MM-dd').split('-').map(Number);
  return Math.round(Date.UTC(dateParts[0], dateParts[1] - 1, dateParts[2]) / MILLISECONDS_PER_DAY);
}
