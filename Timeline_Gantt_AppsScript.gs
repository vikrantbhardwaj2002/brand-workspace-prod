/**
 * ============================================================================
 *  EDITOR WORK TRACKER — TIMELINE GANTT CHART (Google Apps Script)
 * ============================================================================
 *
 *  Replaces the formula-based "Timeline" sheet with script-based logic.
 *
 *  Reads ONLY two sheets:
 *    - "Daily Tracker"  → the source of truth (you type here)
 *    - "Timeline"       → only cell B2 (optional start date you can type)
 *
 *  Writes to two sheets:
 *    - "Timeline"       → a day-by-day Gantt chart
 *    - "Video Summary"  → where the time went per video, with a colour time-split bar
 *                         (columns A–O keep their old meaning, so the Dashboard keeps working)
 *
 *  Phases drawn per video (one square = one day):
 *    E  Editing            Edit started date        → First draft shared date
 *    R  Revision (editor)  Feedback date N          → Changed shared date N
 *    A  Approval (team)    First draft / Changed shared date → next Feedback date
 *    D  Delivered          Final delivery date (single day)
 *    Any phase that has not ended yet runs up to TODAY (or up to the delivery date).
 *    If a day matches more than one phase: D wins, then E, then R, then A.
 *
 *  When does the Timeline refresh?
 *    - onEdit : whenever someone edits Daily Tracker (columns A–AC) or Timeline!B2
 *    - onOpen : every time the spreadsheet is opened
 *    - Daily  : optional time trigger (menu "Timeline → Turn on daily auto-refresh")
 *    - Manual : menu "Timeline → Refresh timeline now"
 *
 *  SETUP
 *    1. Extensions → Apps Script → paste this whole file → Save.
 *    2. Reload the spreadsheet. A "Timeline" menu appears.
 *    3. Click "Timeline → Refresh timeline now" once and approve permissions.
 *    4. (Recommended) Click "Timeline → Turn on daily auto-refresh".
 * ============================================================================
 */


// ─────────────────────────────────────────────────────────────────────────────
//  CONFIGURATION
// ─────────────────────────────────────────────────────────────────────────────

const DAILY_TRACKER_SHEET_NAME = 'Daily Tracker';
const TIMELINE_SHEET_NAME = 'Timeline';

/** First row in Daily Tracker that holds a video (rows 1–2 are headers). */
const DAILY_TRACKER_FIRST_VIDEO_ROW = 3;   // old layout; the real row is detected by findDailyTrackerFirstVideoRow()

/** Readable layout: row 1 = title, row 2 = phase groups, row 3 = column titles, row 4+ = videos. */
const DAILY_TRACKER_READABLE_HEADER_ROW = 3;
const DAILY_TRACKER_VIDEO_ROW_CAPACITY = 200;
const DAILY_TRACKER_LAST_COLUMN = 35;      // AI

/** Column numbers in Daily Tracker (A = 1, B = 2, ...). */
const DAILY_TRACKER_COLUMN = {
  CATEGORY: 1,                 // A
  TITLE: 2,                    // B
  EDITOR: 3,                   // C
  EDIT_STARTED_DATE: 4,        // D
  FIRST_DRAFT_SHARED_DATE: 5,  // E
  FIRST_FEEDBACK_DATE: 7,      // G  (then H = changed shared 1, I = feedback 2, ...)
  STATUS: 27,                  // AA
  FINAL_DELIVERY_DATE: 28,     // AB
  ALLOTTED_EDIT_DAYS: 29,      // AC
  EDIT_TIME_TAKEN_DAYS: 30,    // AD (only used by the one-time formula fix)
};

/** Last Daily Tracker column the script reads (everything you type lives in A–AC). */
const DAILY_TRACKER_LAST_INPUT_COLUMN = DAILY_TRACKER_COLUMN.ALLOTTED_EDIT_DAYS;

const VIDEO_SUMMARY_SHEET_NAME = 'Video Summary';

/**
 * Layout of the Video Summary sheet. Columns A–O keep the SAME meaning as the old
 * formula version, so anything that reads them (e.g. the Dashboard) keeps working.
 */
const VIDEO_SUMMARY_LAYOUT = {
  TITLE_AND_LEGEND_ROW: 1,
  HEADER_ROW: 2,
  FIRST_VIDEO_ROW: 3,
  MINIMUM_ROW_COUNT: 202,              // old formulas covered rows 3–202; never shrink below that
  COLUMN_TITLES: [
    'Category', 'Title', 'Editor', 'Status', 'Allotted edit days', 'Edit time taken',
    'Edit over / (under)', 'Revision time', 'Approval time', 'Total turnaround',
    'Feedback rounds', 'Edit % of time', 'Revision % of time', 'Approval % of time', 'Rank helper',
  ],                                   // A … O
  STATUS_COLUMN: 4,                    // D
  EDIT_OVER_UNDER_COLUMN: 7,           // G
  FIRST_DAYS_COLUMN: 5,                // E
  LAST_DAYS_COLUMN: 11,                // K
  FIRST_PERCENT_COLUMN: 12,            // L
  LAST_PERCENT_COLUMN: 14,             // N
  RANK_HELPER_COLUMN: 15,              // O (hidden)
  EDIT_DEADLINE_COLUMN: 16,            // P
  SPACER_COLUMN: 17,                   // Q
  FIRST_TIME_SPLIT_BAR_COLUMN: 18,     // R
  TIME_SPLIT_BAR_CELL_COUNT: 20,       // R … AK  (each cell = 5% of the video's time)
};

/** Soft "chip" colours for status and deadline cells (light tint + dark text of the same hue). */
const STATUS_CHIP_STYLES = {
  'Editing':           { background: '#E3ECFD', textColor: '#2B5BC4' },
  'Draft Shared':      { background: '#EFE9FA', textColor: '#5B3FA0' },
  'Awaiting Approval': { background: '#EFE9FA', textColor: '#5B3FA0' },
  'In Revision':       { background: '#FDF0DC', textColor: '#8A5300' },
  'Delivered':         { background: '#DDF3E8', textColor: '#1D7A4D' },
  'On time':           { background: '#DDF3E8', textColor: '#1D7A4D' },
  'Delayed':           { background: '#FCE4E1', textColor: '#B3261E' },
};

const MAXIMUM_FEEDBACK_ROUNDS = 10;

/** Layout of the Timeline sheet that this script draws. */
const TIMELINE_LAYOUT = {
  TITLE_AND_LEGEND_ROW: 1,
  MONTH_ROW: 2,
  DAY_NUMBER_ROW: 3,
  FIRST_VIDEO_ROW: 4,
  VIDEO_TITLE_COLUMN: 1,       // A
  EDITOR_COLUMN: 2,            // B
  TOTAL_DAYS_COLUMN: 3,        // C
  FIRST_DAY_COLUMN: 4,         // D
  START_DATE_INPUT_ROW: 2,     // B2 = "Timeline starts on" (you may type a date here)
  START_DATE_INPUT_COLUMN: 2,
};

/** How many days the Gantt chart shows. */
const TIMELINE_WINDOW = {
  MINIMUM_NUMBER_OF_DAYS: 30,
  MAXIMUM_NUMBER_OF_DAYS: 180,
  EXTRA_DAYS_AFTER_LATEST_DATE: 3,
  DAYS_BEFORE_TODAY_WHEN_NO_VIDEOS: 7,
};

/** Phase colours — each colour says what is happening. */
const PHASE_STYLES = [
  { code: 'E', label: 'Editing',           background: '#5B8DEF', textColor: '#FFFFFF' }, // soft blue   = work in progress
  { code: 'R', label: 'Revision (editor)', background: '#F2A541', textColor: '#4A2B00' }, // warm amber  = needs attention
  { code: 'A', label: 'Approval (team)',   background: '#A78BDA', textColor: '#FFFFFF' }, // lavender    = waiting on team
  { code: 'D', label: 'Delivered',         background: '#2FA36B', textColor: '#FFFFFF' }, // emerald     = done
];

const PHASE_STYLE_BY_CODE = PHASE_STYLES.reduce(function (lookup, phaseStyle) {
  lookup[phaseStyle.code] = phaseStyle;
  return lookup;
}, {});

/** Neutral colours for the rest of the chart. */
const TIMELINE_THEME = {
  TITLE_TEXT_COLOR: '#2C2C2A',
  HEADER_TEXT_COLOR: '#5F5E5A',
  MUTED_TEXT_COLOR: '#A3A29C',
  EMPTY_WEEKDAY_BACKGROUND: '#FAFAF9',
  EMPTY_WEEKEND_BACKGROUND: '#EFEFEC',
  TODAY_HEADER_BACKGROUND: '#E5624E',
  TODAY_HEADER_TEXT_COLOR: '#FFFFFF',
  TODAY_COLUMN_TINT: '#FDEDEA',
  GRID_LINE_COLOR: '#FFFFFF',
  INPUT_CELL_BACKGROUND: '#FFF8E1',
  INPUT_CELL_TEXT_COLOR: '#1A56DB',
  ROW_DIVIDER_COLOR: '#ECECE8',
  FONT_FAMILY: 'Inter',
};

const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000;


// ─────────────────────────────────────────────────────────────────────────────
//  TRIGGERS AND MENU
// ─────────────────────────────────────────────────────────────────────────────

/** Simple trigger: runs automatically when the spreadsheet opens. */
function onOpen() {
  addTimelineMenu();
  rebuildTimelineSafely();
}

/** Simple trigger: runs automatically after every manual edit. */
function onEdit(editEvent) {
  if (!editEvent || !editEvent.range) return;

  const editedRange = editEvent.range;
  const editedSheetName = editedRange.getSheet().getName();

  const isDailyTrackerVideoEdit =
    editedSheetName === DAILY_TRACKER_SHEET_NAME &&
    editedRange.getLastRow() >= findDailyTrackerFirstVideoRow(editedRange.getSheet()) &&
    editedRange.getColumn() <= DAILY_TRACKER_LAST_INPUT_COLUMN;

  const isTimelineStartDateEdit =
    editedSheetName === TIMELINE_SHEET_NAME &&
    isCellInsideRange(TIMELINE_LAYOUT.START_DATE_INPUT_ROW, TIMELINE_LAYOUT.START_DATE_INPUT_COLUMN, editedRange);

  if (isDailyTrackerVideoEdit || isTimelineStartDateEdit) {
    rebuildTimelineSafely();
  }
}

/** Handler for the optional daily time trigger (keeps "until today" phases current). */
function refreshTimelineEveryDay() {
  rebuildTimelineSafely();
}

function addTimelineMenu() {
  try {
    SpreadsheetApp.getUi()
      .createMenu('Timeline')
      .addItem('Set up everything (run once)', 'setUpEverythingOnce')
      .addSeparator()
      .addItem('Refresh timeline and video summary now', 'rebuildTimelineSafely')
      .addItem('Turn on daily auto-refresh', 'installDailyRefreshTrigger')
      .addSeparator()
      .addItem('Restyle Daily Tracker', 'styleDailyTrackerForReadability')
      .addItem('Fix "Edit time taken" formula (one time)', 'fixEditTimeTakenFormulaInDailyTracker')
      .addToUi();
  } catch (menuError) {
    // getUi() is not available when run from a time trigger — safe to ignore.
  }
}

/** Creates one daily time trigger (removes any older copy first). */
function installDailyRefreshTrigger() {
  const handlerFunctionName = 'refreshTimelineEveryDay';

  ScriptApp.getProjectTriggers()
    .filter(function (existingTrigger) { return existingTrigger.getHandlerFunction() === handlerFunctionName; })
    .forEach(function (existingTrigger) { ScriptApp.deleteTrigger(existingTrigger); });

  ScriptApp.newTrigger(handlerFunctionName)
    .timeBased()
    .everyDays(1)
    .atHour(6)
    .create();

  SpreadsheetApp.getActive().toast('Timeline will refresh every morning around 6 AM.', 'Daily auto-refresh on', 5);
}


// ─────────────────────────────────────────────────────────────────────────────
//  MAIN BUILD
// ─────────────────────────────────────────────────────────────────────────────

/** Rebuilds the Timeline while holding a lock, so two quick edits never collide. */
function rebuildTimelineSafely() {
  const scriptLock = LockService.getDocumentLock();
  if (!scriptLock.tryLock(20000)) return;
  try {
    rebuildTimelineGanttChart();
  } finally {
    scriptLock.releaseLock();
  }
}

function rebuildTimelineGanttChart() {
  const spreadsheet = SpreadsheetApp.getActive();
  const spreadsheetTimeZone = spreadsheet.getSpreadsheetTimeZone();
  const todayDayNumber = convertDateToDayNumber(new Date(), spreadsheetTimeZone);

  const dailyTrackerSheet = spreadsheet.getSheetByName(DAILY_TRACKER_SHEET_NAME);
  if (!dailyTrackerSheet) {
    throw new Error('Sheet "' + DAILY_TRACKER_SHEET_NAME + '" was not found.');
  }
  const timelineSheet =
    spreadsheet.getSheetByName(TIMELINE_SHEET_NAME) || spreadsheet.insertSheet(TIMELINE_SHEET_NAME);

  const videos = readVideosFromDailyTracker(dailyTrackerSheet, spreadsheetTimeZone);
  const userChosenStartDayNumber = readUserChosenTimelineStartDay(timelineSheet, spreadsheetTimeZone);
  const timelineWindow = calculateTimelineWindow(videos, userChosenStartDayNumber, todayDayNumber);

  prepareEmptyTimelineSheet(timelineSheet, timelineWindow.numberOfDays, videos.length);
  drawTitleAndPhaseLegend(timelineSheet);
  drawStartDateInputCell(timelineSheet, userChosenStartDayNumber, timelineWindow.firstDayNumber, spreadsheetTimeZone);
  drawMonthAndDayHeaders(timelineSheet, timelineWindow, todayDayNumber);
  drawVideoLanes(timelineSheet, videos, timelineWindow, todayDayNumber);
  applyColumnWidthsRowHeightsAndFreeze(timelineSheet, timelineWindow.numberOfDays, videos.length);

  const videoSummarySheet =
    spreadsheet.getSheetByName(VIDEO_SUMMARY_SHEET_NAME) || spreadsheet.insertSheet(VIDEO_SUMMARY_SHEET_NAME);
  rebuildVideoSummarySheet(videoSummarySheet, videos, todayDayNumber);
}


// ─────────────────────────────────────────────────────────────────────────────
//  READING DATA
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Reads every video row from Daily Tracker.
 * All dates are converted to "day numbers" (whole days since 1970-01-01)
 * so comparisons are simple and never affected by time-of-day.
 */
function readVideosFromDailyTracker(dailyTrackerSheet, spreadsheetTimeZone) {
  const firstVideoRow = findDailyTrackerFirstVideoRow(dailyTrackerSheet);
  const lastFilledRow = dailyTrackerSheet.getLastRow();
  if (lastFilledRow < firstVideoRow) return [];

  const numberOfVideoRows = lastFilledRow - firstVideoRow + 1;
  const trackerRows = dailyTrackerSheet
    .getRange(firstVideoRow, 1, numberOfVideoRows, DAILY_TRACKER_LAST_INPUT_COLUMN)
    .getValues();

  const videos = [];

  trackerRows.forEach(function (trackerRow) {
    const readCell = function (columnNumber) { return trackerRow[columnNumber - 1]; };
    const readDay = function (columnNumber) { return convertDateToDayNumber(readCell(columnNumber), spreadsheetTimeZone); };

    const videoTitle = String(readCell(DAILY_TRACKER_COLUMN.TITLE)).trim();
    if (!videoTitle) return;

    const feedbackDayNumbers = [];
    const changesSharedDayNumbers = [];
    for (let roundIndex = 0; roundIndex < MAXIMUM_FEEDBACK_ROUNDS; roundIndex++) {
      const feedbackColumn = DAILY_TRACKER_COLUMN.FIRST_FEEDBACK_DATE + roundIndex * 2;
      const changesSharedColumn = feedbackColumn + 1;
      feedbackDayNumbers.push(readDay(feedbackColumn));
      changesSharedDayNumbers.push(readDay(changesSharedColumn));
    }

    const allottedEditDaysCell = readCell(DAILY_TRACKER_COLUMN.ALLOTTED_EDIT_DAYS);

    videos.push({
      title: videoTitle,
      category: String(readCell(DAILY_TRACKER_COLUMN.CATEGORY)).trim(),
      status: String(readCell(DAILY_TRACKER_COLUMN.STATUS)).trim(),
      allottedEditDays:
        allottedEditDaysCell === '' || isNaN(Number(allottedEditDaysCell)) ? null : Number(allottedEditDaysCell),
      editorName: String(readCell(DAILY_TRACKER_COLUMN.EDITOR)).trim(),
      editStartedDayNumber: readDay(DAILY_TRACKER_COLUMN.EDIT_STARTED_DATE),
      firstDraftSharedDayNumber: readDay(DAILY_TRACKER_COLUMN.FIRST_DRAFT_SHARED_DATE),
      feedbackDayNumbers: feedbackDayNumbers,
      changesSharedDayNumbers: changesSharedDayNumbers,
      finalDeliveryDayNumber: readDay(DAILY_TRACKER_COLUMN.FINAL_DELIVERY_DATE),
    });
  });

  return videos;
}

/** Returns the date typed in Timeline!B2, or null when B2 is blank (= automatic start). */
function readUserChosenTimelineStartDay(timelineSheet, spreadsheetTimeZone) {
  const startDateInputCell = timelineSheet.getRange(
    TIMELINE_LAYOUT.START_DATE_INPUT_ROW,
    TIMELINE_LAYOUT.START_DATE_INPUT_COLUMN
  );
  if (startDateInputCell.getFormula()) return null; // old formula version → treat as automatic
  return convertDateToDayNumber(startDateInputCell.getValue(), spreadsheetTimeZone);
}


// ─────────────────────────────────────────────────────────────────────────────
//  PHASE LOGIC
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Builds the list of phase windows for one video, in priority order
 * (Editing first, then Revision, then Approval). Each window covers
 * startDayNumber (inclusive) up to endDayNumberExclusive.
 */
function buildPhaseWindowsForVideo(video, todayDayNumber) {
  if (video.editStartedDayNumber === null) return [];

  const openPhaseEndDayNumber =
    video.finalDeliveryDayNumber !== null ? video.finalDeliveryDayNumber : todayDayNumber + 1;

  const endDayOrStillOpen = function (endDayNumber) {
    return endDayNumber !== null ? endDayNumber : openPhaseEndDayNumber;
  };

  const phaseWindows = [];

  // Editing: edit started → first draft shared
  phaseWindows.push({
    code: 'E',
    startDayNumber: video.editStartedDayNumber,
    endDayNumberExclusive: endDayOrStillOpen(video.firstDraftSharedDayNumber),
  });

  // Revision: feedback N → changes shared N
  for (let roundIndex = 0; roundIndex < MAXIMUM_FEEDBACK_ROUNDS; roundIndex++) {
    const feedbackDayNumber = video.feedbackDayNumbers[roundIndex];
    if (feedbackDayNumber === null) continue;
    phaseWindows.push({
      code: 'R',
      startDayNumber: feedbackDayNumber,
      endDayNumberExclusive: endDayOrStillOpen(video.changesSharedDayNumbers[roundIndex]),
    });
  }

  // Approval: first draft shared → feedback 1
  if (video.firstDraftSharedDayNumber !== null) {
    phaseWindows.push({
      code: 'A',
      startDayNumber: video.firstDraftSharedDayNumber,
      endDayNumberExclusive: endDayOrStillOpen(video.feedbackDayNumbers[0]),
    });
  }

  // Approval: changes shared N → feedback N+1
  for (let roundIndex = 0; roundIndex < MAXIMUM_FEEDBACK_ROUNDS; roundIndex++) {
    const changesSharedDayNumber = video.changesSharedDayNumbers[roundIndex];
    if (changesSharedDayNumber === null) continue;
    const nextFeedbackDayNumber =
      roundIndex + 1 < MAXIMUM_FEEDBACK_ROUNDS ? video.feedbackDayNumbers[roundIndex + 1] : null;
    phaseWindows.push({
      code: 'A',
      startDayNumber: changesSharedDayNumber,
      endDayNumberExclusive: endDayOrStillOpen(nextFeedbackDayNumber),
    });
  }

  return phaseWindows;
}

/** Returns 'D', 'E', 'R', 'A' or '' for one video on one day. */
function findPhaseCodeForDay(video, phaseWindows, dayNumber) {
  if (video.editStartedDayNumber === null) return '';
  if (video.finalDeliveryDayNumber === dayNumber) return 'D';

  for (let windowIndex = 0; windowIndex < phaseWindows.length; windowIndex++) {
    const phaseWindow = phaseWindows[windowIndex];
    const isDayInsideWindow =
      dayNumber >= phaseWindow.startDayNumber && dayNumber < phaseWindow.endDayNumberExclusive;
    if (isDayInsideWindow) return phaseWindow.code;
  }
  return '';
}

/** Total days from edit start to delivery (or to today if not delivered yet). */
function calculateTotalTurnaroundDays(video, todayDayNumber) {
  if (video.editStartedDayNumber === null) return '';
  const endDayNumber = video.finalDeliveryDayNumber !== null ? video.finalDeliveryDayNumber : todayDayNumber;
  return endDayNumber - video.editStartedDayNumber;
}

/** Decides the first day and how many days the chart shows. */
function calculateTimelineWindow(videos, userChosenStartDayNumber, todayDayNumber) {
  const allKnownDayNumbers = [todayDayNumber];
  const editStartedDayNumbers = [];

  videos.forEach(function (video) {
    if (video.editStartedDayNumber !== null) editStartedDayNumbers.push(video.editStartedDayNumber);
    [video.editStartedDayNumber, video.firstDraftSharedDayNumber, video.finalDeliveryDayNumber]
      .concat(video.feedbackDayNumbers, video.changesSharedDayNumbers)
      .forEach(function (dayNumber) { if (dayNumber !== null) allKnownDayNumbers.push(dayNumber); });
  });

  let firstDayNumber;
  if (userChosenStartDayNumber !== null) {
    firstDayNumber = userChosenStartDayNumber;
  } else if (editStartedDayNumbers.length > 0) {
    firstDayNumber = Math.min.apply(null, editStartedDayNumbers);
  } else {
    firstDayNumber = todayDayNumber - TIMELINE_WINDOW.DAYS_BEFORE_TODAY_WHEN_NO_VIDEOS;
  }

  const lastDayNumber = Math.max.apply(null, allKnownDayNumbers) + TIMELINE_WINDOW.EXTRA_DAYS_AFTER_LATEST_DATE;
  const neededNumberOfDays = lastDayNumber - firstDayNumber + 1;
  const numberOfDays = Math.min(
    TIMELINE_WINDOW.MAXIMUM_NUMBER_OF_DAYS,
    Math.max(TIMELINE_WINDOW.MINIMUM_NUMBER_OF_DAYS, neededNumberOfDays)
  );

  return { firstDayNumber: firstDayNumber, numberOfDays: numberOfDays };
}


// ─────────────────────────────────────────────────────────────────────────────
//  DRAWING THE TIMELINE SHEET
// ─────────────────────────────────────────────────────────────────────────────

/** Wipes old formulas, formatting, merges and colour rules, and sizes the sheet. */
function prepareEmptyTimelineSheet(timelineSheet, numberOfDays, numberOfVideos) {
  const requiredColumnCount = TIMELINE_LAYOUT.FIRST_DAY_COLUMN - 1 + numberOfDays;
  const requiredRowCount = TIMELINE_LAYOUT.FIRST_VIDEO_ROW - 1 + Math.max(numberOfVideos, 1);

  const currentColumnCount = timelineSheet.getMaxColumns();
  if (currentColumnCount < requiredColumnCount) {
    timelineSheet.insertColumnsAfter(currentColumnCount, requiredColumnCount - currentColumnCount);
  }
  const currentRowCount = timelineSheet.getMaxRows();
  if (currentRowCount < requiredRowCount) {
    timelineSheet.insertRowsAfter(currentRowCount, requiredRowCount - currentRowCount);
  }

  timelineSheet.setFrozenRows(0);
  timelineSheet.setFrozenColumns(0);

  const wholeSheetRange = timelineSheet.getRange(1, 1, timelineSheet.getMaxRows(), timelineSheet.getMaxColumns());
  wholeSheetRange.breakApart();
  wholeSheetRange.clear();
  timelineSheet.setConditionalFormatRules([]);
  timelineSheet.showColumns(1, timelineSheet.getMaxColumns());

  // Remove leftover columns/rows so the chart ends cleanly.
  const extraColumnCount = timelineSheet.getMaxColumns() - requiredColumnCount;
  if (extraColumnCount > 0) timelineSheet.deleteColumns(requiredColumnCount + 1, extraColumnCount);
  const extraRowCount = timelineSheet.getMaxRows() - requiredRowCount;
  if (extraRowCount > 0) timelineSheet.deleteRows(requiredRowCount + 1, extraRowCount);

  timelineSheet.setHiddenGridlines(true);
  timelineSheet
    .getRange(1, 1, timelineSheet.getMaxRows(), timelineSheet.getMaxColumns())
    .setFontFamily(TIMELINE_THEME.FONT_FAMILY)
    .setVerticalAlignment('middle');
}

/** Row 1: title on the left, colour legend over the day columns. */
function drawTitleAndPhaseLegend(timelineSheet) {
  timelineSheet
    .getRange(TIMELINE_LAYOUT.TITLE_AND_LEGEND_ROW, TIMELINE_LAYOUT.VIDEO_TITLE_COLUMN)
    .setValue('Timeline — day by day')
    .setFontSize(14)
    .setFontWeight('bold')
    .setFontColor(TIMELINE_THEME.TITLE_TEXT_COLOR);

  const legendBlockWidthInDays = 4;
  const gapBetweenLegendBlocks = 1;
  let legendColumn = TIMELINE_LAYOUT.FIRST_DAY_COLUMN;

  const legendItems = PHASE_STYLES.concat([{
    label: 'Today',
    background: TIMELINE_THEME.TODAY_HEADER_BACKGROUND,
    textColor: TIMELINE_THEME.TODAY_HEADER_TEXT_COLOR,
  }]);

  legendItems.forEach(function (legendItem) {
    timelineSheet
      .getRange(TIMELINE_LAYOUT.TITLE_AND_LEGEND_ROW, legendColumn, 1, legendBlockWidthInDays)
      .merge()
      .setValue(legendItem.label)
      .setBackground(legendItem.background)
      .setFontColor(legendItem.textColor)
      .setFontSize(9)
      .setFontWeight('bold')
      .setHorizontalAlignment('center');
    legendColumn += legendBlockWidthInDays + gapBetweenLegendBlocks;
  });
}

/** Row 2 (A–C): the optional start-date input. Blank B2 = automatic start. */
function drawStartDateInputCell(timelineSheet, userChosenStartDayNumber, effectiveFirstDayNumber, spreadsheetTimeZone) {
  const inputRow = TIMELINE_LAYOUT.START_DATE_INPUT_ROW;

  timelineSheet
    .getRange(inputRow, TIMELINE_LAYOUT.VIDEO_TITLE_COLUMN)
    .setValue('Timeline starts on (type a date, or leave blank for auto):')
    .setFontSize(9)
    .setFontColor(TIMELINE_THEME.HEADER_TEXT_COLOR);

  const startDateInputCell = timelineSheet.getRange(inputRow, TIMELINE_LAYOUT.START_DATE_INPUT_COLUMN);
  startDateInputCell
    .setBackground(TIMELINE_THEME.INPUT_CELL_BACKGROUND)
    .setFontColor(TIMELINE_THEME.INPUT_CELL_TEXT_COLOR)
    .setNumberFormat('dd mmm yyyy')
    .setHorizontalAlignment('center');
  if (userChosenStartDayNumber !== null) {
    startDateInputCell.setValue(convertDayNumberToSheetDate(userChosenStartDayNumber, spreadsheetTimeZone));
  }

  const startModeDescription = userChosenStartDayNumber !== null
    ? 'Manual start'
    : 'Auto: ' + Utilities.formatDate(convertDayNumberToUtcDate(effectiveFirstDayNumber), 'UTC', 'dd MMM');
  timelineSheet
    .getRange(inputRow, TIMELINE_LAYOUT.TOTAL_DAYS_COLUMN)
    .setValue(startModeDescription)
    .setFontSize(8)
    .setFontColor(TIMELINE_THEME.MUTED_TEXT_COLOR);
}

/** Row 2: month names. Row 3: column titles + day numbers (today in coral, weekends muted). */
function drawMonthAndDayHeaders(timelineSheet, timelineWindow, todayDayNumber) {
  const monthLabels = [];
  const dayNumberLabels = [];
  const dayHeaderBackgrounds = [];
  const dayHeaderTextColors = [];

  for (let dayOffset = 0; dayOffset < timelineWindow.numberOfDays; dayOffset++) {
    const dayNumber = timelineWindow.firstDayNumber + dayOffset;
    const calendarDate = convertDayNumberToUtcDate(dayNumber);
    const isFirstColumnOrFirstOfMonth = dayOffset === 0 || calendarDate.getUTCDate() === 1;

    monthLabels.push(isFirstColumnOrFirstOfMonth ? Utilities.formatDate(calendarDate, 'UTC', 'MMM yyyy') : '');
    dayNumberLabels.push(calendarDate.getUTCDate());

    if (dayNumber === todayDayNumber) {
      dayHeaderBackgrounds.push(TIMELINE_THEME.TODAY_HEADER_BACKGROUND);
      dayHeaderTextColors.push(TIMELINE_THEME.TODAY_HEADER_TEXT_COLOR);
    } else if (isWeekendDay(dayNumber)) {
      dayHeaderBackgrounds.push(TIMELINE_THEME.EMPTY_WEEKEND_BACKGROUND);
      dayHeaderTextColors.push(TIMELINE_THEME.MUTED_TEXT_COLOR);
    } else {
      dayHeaderBackgrounds.push('#FFFFFF');
      dayHeaderTextColors.push(TIMELINE_THEME.HEADER_TEXT_COLOR);
    }
  }

  timelineSheet
    .getRange(TIMELINE_LAYOUT.MONTH_ROW, TIMELINE_LAYOUT.FIRST_DAY_COLUMN, 1, timelineWindow.numberOfDays)
    .setValues([monthLabels])
    .setFontSize(9)
    .setFontWeight('bold')
    .setFontColor(TIMELINE_THEME.HEADER_TEXT_COLOR)
    .setWrap(false);

  timelineSheet
    .getRange(TIMELINE_LAYOUT.DAY_NUMBER_ROW, TIMELINE_LAYOUT.VIDEO_TITLE_COLUMN, 1, 3)
    .setValues([['Video', 'Editor', 'Total days']])
    .setFontSize(10)
    .setFontWeight('bold')
    .setFontColor(TIMELINE_THEME.HEADER_TEXT_COLOR);

  timelineSheet
    .getRange(TIMELINE_LAYOUT.DAY_NUMBER_ROW, TIMELINE_LAYOUT.FIRST_DAY_COLUMN, 1, timelineWindow.numberOfDays)
    .setValues([dayNumberLabels])
    .setBackgrounds([dayHeaderBackgrounds])
    .setFontColors([dayHeaderTextColors])
    .setFontSize(9)
    .setFontWeight('bold')
    .setHorizontalAlignment('center')
    .setBorder(true, true, true, true, true, true, TIMELINE_THEME.GRID_LINE_COLOR, SpreadsheetApp.BorderStyle.SOLID);
}

/** Rows 4+: one lane per video, coloured by phase. Written in a few batch calls for speed. */
function drawVideoLanes(timelineSheet, videos, timelineWindow, todayDayNumber) {
  const firstVideoRow = TIMELINE_LAYOUT.FIRST_VIDEO_ROW;

  if (videos.length === 0) {
    timelineSheet
      .getRange(firstVideoRow, TIMELINE_LAYOUT.VIDEO_TITLE_COLUMN)
      .setValue('No videos yet — add a title in "' + DAILY_TRACKER_SHEET_NAME + '".')
      .setFontColor(TIMELINE_THEME.MUTED_TEXT_COLOR);
    return;
  }

  const videoDetailRows = [];
  const laneCodeRows = [];
  const laneBackgroundRows = [];
  const laneTextColorRows = [];

  videos.forEach(function (video) {
    videoDetailRows.push([
      convertToPlainText(video.title),
      convertToPlainText(video.editorName),
      calculateTotalTurnaroundDays(video, todayDayNumber),
    ]);

    const phaseWindows = buildPhaseWindowsForVideo(video, todayDayNumber);
    const laneCodes = [];
    const laneBackgrounds = [];
    const laneTextColors = [];

    for (let dayOffset = 0; dayOffset < timelineWindow.numberOfDays; dayOffset++) {
      const dayNumber = timelineWindow.firstDayNumber + dayOffset;
      const phaseCode = findPhaseCodeForDay(video, phaseWindows, dayNumber);
      const phaseStyle = PHASE_STYLE_BY_CODE[phaseCode];

      laneCodes.push(phaseCode);
      if (phaseStyle) {
        laneBackgrounds.push(phaseStyle.background);
        laneTextColors.push(phaseStyle.textColor);
      } else {
        laneBackgrounds.push(chooseEmptyDayBackground(dayNumber, todayDayNumber));
        laneTextColors.push(TIMELINE_THEME.MUTED_TEXT_COLOR);
      }
    }

    laneCodeRows.push(laneCodes);
    laneBackgroundRows.push(laneBackgrounds);
    laneTextColorRows.push(laneTextColors);
  });

  timelineSheet
    .getRange(firstVideoRow, TIMELINE_LAYOUT.VIDEO_TITLE_COLUMN, videos.length, 3)
    .setValues(videoDetailRows)
    .setFontSize(10)
    .setFontColor(TIMELINE_THEME.TITLE_TEXT_COLOR)
    .setWrapStrategy(SpreadsheetApp.WrapStrategy.CLIP);

  timelineSheet
    .getRange(firstVideoRow, TIMELINE_LAYOUT.EDITOR_COLUMN, videos.length, 1)
    .setFontColor(TIMELINE_THEME.HEADER_TEXT_COLOR);

  timelineSheet
    .getRange(firstVideoRow, TIMELINE_LAYOUT.TOTAL_DAYS_COLUMN, videos.length, 1)
    .setHorizontalAlignment('center')
    .setFontColor(TIMELINE_THEME.HEADER_TEXT_COLOR);

  timelineSheet
    .getRange(firstVideoRow, TIMELINE_LAYOUT.FIRST_DAY_COLUMN, videos.length, timelineWindow.numberOfDays)
    .setValues(laneCodeRows)
    .setBackgrounds(laneBackgroundRows)
    .setFontColors(laneTextColorRows)
    .setFontSize(8)
    .setFontWeight('bold')
    .setHorizontalAlignment('center')
    .setBorder(true, true, true, true, true, true, TIMELINE_THEME.GRID_LINE_COLOR, SpreadsheetApp.BorderStyle.SOLID_MEDIUM);
}

function chooseEmptyDayBackground(dayNumber, todayDayNumber) {
  if (dayNumber === todayDayNumber) return TIMELINE_THEME.TODAY_COLUMN_TINT;
  if (isWeekendDay(dayNumber)) return TIMELINE_THEME.EMPTY_WEEKEND_BACKGROUND;
  return TIMELINE_THEME.EMPTY_WEEKDAY_BACKGROUND;
}

function applyColumnWidthsRowHeightsAndFreeze(timelineSheet, numberOfDays, numberOfVideos) {
  timelineSheet.setColumnWidth(TIMELINE_LAYOUT.VIDEO_TITLE_COLUMN, 240);
  timelineSheet.setColumnWidth(TIMELINE_LAYOUT.EDITOR_COLUMN, 110);
  timelineSheet.setColumnWidth(TIMELINE_LAYOUT.TOTAL_DAYS_COLUMN, 80);
  timelineSheet.setColumnWidths(TIMELINE_LAYOUT.FIRST_DAY_COLUMN, numberOfDays, 26);

  timelineSheet.setRowHeight(TIMELINE_LAYOUT.TITLE_AND_LEGEND_ROW, 30);
  timelineSheet.setRowHeight(TIMELINE_LAYOUT.MONTH_ROW, 22);
  timelineSheet.setRowHeight(TIMELINE_LAYOUT.DAY_NUMBER_ROW, 26);
  timelineSheet.setRowHeights(TIMELINE_LAYOUT.FIRST_VIDEO_ROW, Math.max(numberOfVideos, 1), 26);

  timelineSheet.setFrozenRows(TIMELINE_LAYOUT.DAY_NUMBER_ROW);
  timelineSheet.setFrozenColumns(TIMELINE_LAYOUT.TOTAL_DAYS_COLUMN);
}


// ─────────────────────────────────────────────────────────────────────────────
//  VIDEO SUMMARY — where the time went
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Works out, for one video, how many days went into editing, revision and approval.
 * Any phase that has not ended yet counts up to the delivery date, or up to today.
 */
function calculateVideoTimeBreakdown(video, todayDayNumber) {
  const emptyBreakdown = {
    editTimeTakenDays: '', editOverUnderDays: '', revisionTimeDays: '', approvalTimeDays: '',
    totalTurnaroundDays: '', feedbackRoundCount: '', editShareOfTime: '', revisionShareOfTime: '',
    approvalShareOfTime: '', editDeadlineResult: '',
  };
  if (video.editStartedDayNumber === null) return emptyBreakdown;

  const stillOpenEndDayNumber =
    video.finalDeliveryDayNumber !== null ? video.finalDeliveryDayNumber : todayDayNumber;
  const endDayOrStillOpen = function (endDayNumber) {
    return endDayNumber !== null ? endDayNumber : stillOpenEndDayNumber;
  };

  const editTimeTakenDays =
    (video.firstDraftSharedDayNumber !== null ? video.firstDraftSharedDayNumber : todayDayNumber) -
    video.editStartedDayNumber;

  let revisionTimeDays = 0;
  let approvalTimeDays = 0;
  let feedbackRoundCount = 0;

  if (video.firstDraftSharedDayNumber !== null) {
    approvalTimeDays += endDayOrStillOpen(video.feedbackDayNumbers[0]) - video.firstDraftSharedDayNumber;
  }

  for (let roundIndex = 0; roundIndex < MAXIMUM_FEEDBACK_ROUNDS; roundIndex++) {
    const feedbackDayNumber = video.feedbackDayNumbers[roundIndex];
    const changesSharedDayNumber = video.changesSharedDayNumbers[roundIndex];

    if (feedbackDayNumber !== null) {
      feedbackRoundCount++;
      revisionTimeDays += endDayOrStillOpen(changesSharedDayNumber) - feedbackDayNumber;
    }
    if (changesSharedDayNumber !== null) {
      const nextFeedbackDayNumber =
        roundIndex + 1 < MAXIMUM_FEEDBACK_ROUNDS ? video.feedbackDayNumbers[roundIndex + 1] : null;
      approvalTimeDays += endDayOrStillOpen(nextFeedbackDayNumber) - changesSharedDayNumber;
    }
  }

  const editOverUnderDays = video.allottedEditDays !== null ? editTimeTakenDays - video.allottedEditDays : '';
  const totalWorkedDays = editTimeTakenDays + revisionTimeDays + approvalTimeDays;
  const shareOfTotal = function (phaseDays) { return totalWorkedDays > 0 ? phaseDays / totalWorkedDays : ''; };

  return {
    editTimeTakenDays: editTimeTakenDays,
    editOverUnderDays: editOverUnderDays,
    revisionTimeDays: revisionTimeDays,
    approvalTimeDays: approvalTimeDays,
    totalTurnaroundDays: stillOpenEndDayNumber - video.editStartedDayNumber,
    feedbackRoundCount: video.firstDraftSharedDayNumber !== null ? feedbackRoundCount : '',
    editShareOfTime: shareOfTotal(editTimeTakenDays),
    revisionShareOfTime: shareOfTotal(revisionTimeDays),
    approvalShareOfTime: shareOfTotal(approvalTimeDays),
    editDeadlineResult: editOverUnderDays === '' ? '' : (editOverUnderDays <= 0 ? 'On time' : 'Delayed'),
  };
}

/**
 * Splits the time-split bar's cells between editing, revision and approval
 * (largest-remainder rounding, so the cells always add up exactly).
 * Returns a list of phase codes, e.g. ['E','E','E','R','R','A', ...].
 */
function splitBarCellsByPhaseShare(timeBreakdown) {
  const barCellCount = VIDEO_SUMMARY_LAYOUT.TIME_SPLIT_BAR_CELL_COUNT;
  if (timeBreakdown.editShareOfTime === '') return new Array(barCellCount).fill('');

  const phaseShares = [
    { code: 'E', share: timeBreakdown.editShareOfTime },
    { code: 'R', share: timeBreakdown.revisionShareOfTime },
    { code: 'A', share: timeBreakdown.approvalShareOfTime },
  ];
  phaseShares.forEach(function (phaseShare) {
    const exactCellCount = phaseShare.share * barCellCount;
    phaseShare.cellCount = Math.floor(exactCellCount);
    phaseShare.remainder = exactCellCount - phaseShare.cellCount;
  });

  let unassignedCellCount = barCellCount - phaseShares.reduce(function (sum, p) { return sum + p.cellCount; }, 0);
  phaseShares
    .slice()
    .sort(function (first, second) { return second.remainder - first.remainder; })
    .forEach(function (phaseShare) {
      if (unassignedCellCount > 0 && phaseShare.share > 0) { phaseShare.cellCount++; unassignedCellCount--; }
    });

  const barPhaseCodes = [];
  phaseShares.forEach(function (phaseShare) {
    for (let cellIndex = 0; cellIndex < phaseShare.cellCount; cellIndex++) barPhaseCodes.push(phaseShare.code);
  });
  while (barPhaseCodes.length < barCellCount) barPhaseCodes.push('');
  return barPhaseCodes;
}

function rebuildVideoSummarySheet(videoSummarySheet, videos, todayDayNumber) {
  prepareEmptyVideoSummarySheet(videoSummarySheet, videos.length);
  drawVideoSummaryTitleLegendAndHeaders(videoSummarySheet);
  drawVideoSummaryRows(videoSummarySheet, videos, todayDayNumber);
  applyVideoSummaryColumnWidthsAndFreeze(videoSummarySheet, videos.length);
}

function prepareEmptyVideoSummarySheet(videoSummarySheet, numberOfVideos) {
  const requiredColumnCount =
    VIDEO_SUMMARY_LAYOUT.FIRST_TIME_SPLIT_BAR_COLUMN + VIDEO_SUMMARY_LAYOUT.TIME_SPLIT_BAR_CELL_COUNT - 1;
  const requiredRowCount = Math.max(
    VIDEO_SUMMARY_LAYOUT.MINIMUM_ROW_COUNT,
    VIDEO_SUMMARY_LAYOUT.FIRST_VIDEO_ROW - 1 + numberOfVideos
  );

  const currentColumnCount = videoSummarySheet.getMaxColumns();
  if (currentColumnCount < requiredColumnCount) {
    videoSummarySheet.insertColumnsAfter(currentColumnCount, requiredColumnCount - currentColumnCount);
  }
  const currentRowCount = videoSummarySheet.getMaxRows();
  if (currentRowCount < requiredRowCount) {
    videoSummarySheet.insertRowsAfter(currentRowCount, requiredRowCount - currentRowCount);
  }

  videoSummarySheet.setFrozenRows(0);
  videoSummarySheet.setFrozenColumns(0);

  // Rows are cleared, never deleted, so other sheets that point at rows 3–202 keep working.
  const wholeSheetRange = videoSummarySheet.getRange(
    1, 1, videoSummarySheet.getMaxRows(), videoSummarySheet.getMaxColumns()
  );
  wholeSheetRange.breakApart();
  wholeSheetRange.clear();
  videoSummarySheet.setConditionalFormatRules([]);
  videoSummarySheet.showColumns(1, videoSummarySheet.getMaxColumns());

  const extraColumnCount = videoSummarySheet.getMaxColumns() - requiredColumnCount;
  if (extraColumnCount > 0) videoSummarySheet.deleteColumns(requiredColumnCount + 1, extraColumnCount);

  videoSummarySheet.setHiddenGridlines(true);
  videoSummarySheet
    .getRange(1, 1, videoSummarySheet.getMaxRows(), videoSummarySheet.getMaxColumns())
    .setFontFamily(TIMELINE_THEME.FONT_FAMILY)
    .setVerticalAlignment('middle');
}

function drawVideoSummaryTitleLegendAndHeaders(videoSummarySheet) {
  const layout = VIDEO_SUMMARY_LAYOUT;

  videoSummarySheet
    .getRange(layout.TITLE_AND_LEGEND_ROW, 1)
    .setValue('Video summary — where the time went (days)')
    .setFontSize(14)
    .setFontWeight('bold')
    .setFontColor(TIMELINE_THEME.TITLE_TEXT_COLOR);

  // Legend above the time-split bar: Editing | Revision | Approval
  const legendBlocks = [
    { phaseCode: 'E', widthInCells: 6, label: 'Editing' },
    { phaseCode: 'R', widthInCells: 7, label: 'Revision' },
    { phaseCode: 'A', widthInCells: 7, label: 'Approval' },
  ];
  let legendColumn = layout.FIRST_TIME_SPLIT_BAR_COLUMN;
  legendBlocks.forEach(function (legendBlock) {
    const phaseStyle = PHASE_STYLE_BY_CODE[legendBlock.phaseCode];
    videoSummarySheet
      .getRange(layout.TITLE_AND_LEGEND_ROW, legendColumn, 1, legendBlock.widthInCells)
      .merge()
      .setValue(legendBlock.label)
      .setBackground(phaseStyle.background)
      .setFontColor(phaseStyle.textColor)
      .setFontSize(9)
      .setFontWeight('bold')
      .setHorizontalAlignment('center')
      .setBorder(true, true, true, true, null, null, TIMELINE_THEME.GRID_LINE_COLOR, SpreadsheetApp.BorderStyle.SOLID_MEDIUM);
    legendColumn += legendBlock.widthInCells;
  });

  const headerTitles = layout.COLUMN_TITLES.concat(['Edit deadline']);
  videoSummarySheet
    .getRange(layout.HEADER_ROW, 1, 1, headerTitles.length)
    .setValues([headerTitles])
    .setFontSize(10)
    .setFontWeight('bold')
    .setFontColor(TIMELINE_THEME.HEADER_TEXT_COLOR)
    .setWrap(true)
    .setVerticalAlignment('bottom')
    .setBorder(null, null, true, null, null, null, TIMELINE_THEME.ROW_DIVIDER_COLOR, SpreadsheetApp.BorderStyle.SOLID);

  videoSummarySheet
    .getRange(layout.HEADER_ROW, layout.FIRST_TIME_SPLIT_BAR_COLUMN, 1, layout.TIME_SPLIT_BAR_CELL_COUNT)
    .merge()
    .setValue('Time split  (each square = 5%)')
    .setFontSize(10)
    .setFontWeight('bold')
    .setFontColor(TIMELINE_THEME.HEADER_TEXT_COLOR)
    .setHorizontalAlignment('left')
    .setVerticalAlignment('bottom');
}

function drawVideoSummaryRows(videoSummarySheet, videos, todayDayNumber) {
  const layout = VIDEO_SUMMARY_LAYOUT;
  const firstRow = layout.FIRST_VIDEO_ROW;
  const detailColumnCount = layout.EDIT_DEADLINE_COLUMN; // A … P

  if (videos.length === 0) {
    videoSummarySheet
      .getRange(firstRow, 2)
      .setValue('No videos yet — add a title in "' + DAILY_TRACKER_SHEET_NAME + '".')
      .setFontColor(TIMELINE_THEME.MUTED_TEXT_COLOR);
    return;
  }

  const detailValueRows = [];
  const detailBackgroundRows = [];
  const detailTextColorRows = [];
  const barBackgroundRows = [];

  videos.forEach(function (video, videoIndex) {
    const sheetRowNumber = firstRow + videoIndex;
    const timeBreakdown = calculateVideoTimeBreakdown(video, todayDayNumber);
    const rankHelperValue =
      timeBreakdown.totalTurnaroundDays === '' ? '' : timeBreakdown.totalTurnaroundDays + sheetRowNumber / 100000;

    detailValueRows.push([
      convertToPlainText(video.category),
      convertToPlainText(video.title),
      convertToPlainText(video.editorName),
      convertToPlainText(video.status),
      video.allottedEditDays !== null ? video.allottedEditDays : '',
      timeBreakdown.editTimeTakenDays,
      timeBreakdown.editOverUnderDays,
      timeBreakdown.revisionTimeDays,
      timeBreakdown.approvalTimeDays,
      timeBreakdown.totalTurnaroundDays,
      timeBreakdown.feedbackRoundCount,
      timeBreakdown.editShareOfTime,
      timeBreakdown.revisionShareOfTime,
      timeBreakdown.approvalShareOfTime,
      rankHelperValue,
      timeBreakdown.editDeadlineResult,
    ]);

    const rowBackgrounds = new Array(detailColumnCount).fill('#FFFFFF');
    const rowTextColors = new Array(detailColumnCount).fill(TIMELINE_THEME.TITLE_TEXT_COLOR);
    rowTextColors[0] = TIMELINE_THEME.HEADER_TEXT_COLOR; // category
    rowTextColors[2] = TIMELINE_THEME.HEADER_TEXT_COLOR; // editor

    const statusChipStyle = STATUS_CHIP_STYLES[video.status];
    if (statusChipStyle) {
      rowBackgrounds[layout.STATUS_COLUMN - 1] = statusChipStyle.background;
      rowTextColors[layout.STATUS_COLUMN - 1] = statusChipStyle.textColor;
    }

    const deadlineChipStyle = STATUS_CHIP_STYLES[timeBreakdown.editDeadlineResult];
    if (deadlineChipStyle) {
      rowBackgrounds[layout.EDIT_DEADLINE_COLUMN - 1] = deadlineChipStyle.background;
      rowTextColors[layout.EDIT_DEADLINE_COLUMN - 1] = deadlineChipStyle.textColor;
      rowTextColors[layout.EDIT_OVER_UNDER_COLUMN - 1] = deadlineChipStyle.textColor; // red when over, green when under
    }

    detailBackgroundRows.push(rowBackgrounds);
    detailTextColorRows.push(rowTextColors);

    barBackgroundRows.push(splitBarCellsByPhaseShare(timeBreakdown).map(function (phaseCode) {
      return phaseCode ? PHASE_STYLE_BY_CODE[phaseCode].background : TIMELINE_THEME.EMPTY_WEEKDAY_BACKGROUND;
    }));
  });

  const detailRange = videoSummarySheet.getRange(firstRow, 1, videos.length, detailColumnCount);
  detailRange
    .setValues(detailValueRows)
    .setBackgrounds(detailBackgroundRows)
    .setFontColors(detailTextColorRows)
    .setFontSize(10)
    .setWrapStrategy(SpreadsheetApp.WrapStrategy.CLIP)
    .setBorder(null, null, true, null, null, true, TIMELINE_THEME.ROW_DIVIDER_COLOR, SpreadsheetApp.BorderStyle.SOLID);

  videoSummarySheet
    .getRange(firstRow, layout.FIRST_DAYS_COLUMN, videos.length, layout.LAST_DAYS_COLUMN - layout.FIRST_DAYS_COLUMN + 1)
    .setNumberFormat('0')
    .setHorizontalAlignment('center');
  videoSummarySheet
    .getRange(firstRow, layout.EDIT_OVER_UNDER_COLUMN, videos.length, 1)
    .setNumberFormat('+0;-0;0')
    .setFontWeight('bold');
  videoSummarySheet
    .getRange(firstRow, layout.FIRST_PERCENT_COLUMN, videos.length, layout.LAST_PERCENT_COLUMN - layout.FIRST_PERCENT_COLUMN + 1)
    .setNumberFormat('0%')
    .setHorizontalAlignment('center')
    .setFontColor(TIMELINE_THEME.HEADER_TEXT_COLOR);
  videoSummarySheet
    .getRange(firstRow, layout.STATUS_COLUMN, videos.length, 1)
    .setHorizontalAlignment('center')
    .setFontSize(9)
    .setFontWeight('bold');
  videoSummarySheet
    .getRange(firstRow, layout.EDIT_DEADLINE_COLUMN, videos.length, 1)
    .setHorizontalAlignment('center')
    .setFontSize(9)
    .setFontWeight('bold');

  videoSummarySheet
    .getRange(firstRow, layout.FIRST_TIME_SPLIT_BAR_COLUMN, videos.length, layout.TIME_SPLIT_BAR_CELL_COUNT)
    .setBackgrounds(barBackgroundRows)
    .setBorder(true, true, true, true, true, true, TIMELINE_THEME.GRID_LINE_COLOR, SpreadsheetApp.BorderStyle.SOLID_MEDIUM);
}

function applyVideoSummaryColumnWidthsAndFreeze(videoSummarySheet, numberOfVideos) {
  const layout = VIDEO_SUMMARY_LAYOUT;

  videoSummarySheet.setColumnWidth(1, 90);    // Category
  videoSummarySheet.setColumnWidth(2, 240);   // Title
  videoSummarySheet.setColumnWidth(3, 100);   // Editor
  videoSummarySheet.setColumnWidth(4, 130);   // Status
  videoSummarySheet.setColumnWidths(layout.FIRST_DAYS_COLUMN, layout.LAST_PERCENT_COLUMN - layout.FIRST_DAYS_COLUMN + 1, 82);
  videoSummarySheet.setColumnWidth(layout.EDIT_DEADLINE_COLUMN, 96);
  videoSummarySheet.setColumnWidth(layout.SPACER_COLUMN, 16);
  videoSummarySheet.setColumnWidths(layout.FIRST_TIME_SPLIT_BAR_COLUMN, layout.TIME_SPLIT_BAR_CELL_COUNT, 16);
  videoSummarySheet.hideColumns(layout.RANK_HELPER_COLUMN);

  videoSummarySheet.setRowHeight(layout.TITLE_AND_LEGEND_ROW, 30);
  videoSummarySheet.setRowHeight(layout.HEADER_ROW, 40);
  videoSummarySheet.setRowHeights(layout.FIRST_VIDEO_ROW, Math.max(numberOfVideos, 1), 28);

  videoSummarySheet.setFrozenRows(layout.HEADER_ROW);
  videoSummarySheet.setFrozenColumns(3);
}


// ─────────────────────────────────────────────────────────────────────────────
//  DAILY TRACKER — readable layout (one-time styling, keeps all your data)
// ─────────────────────────────────────────────────────────────────────────────

/** Colours for the Daily Tracker header rows, matched to the Timeline phases. */
const DAILY_TRACKER_THEME = {
  VIDEO_GROUP:      { background: '#1E293B', textColor: '#FFFFFF' },
  VIDEO_HEADER:     { background: '#334155', textColor: '#FFFFFF' },
  EDITING_GROUP:    { background: '#5B8DEF', textColor: '#FFFFFF' },
  EDITING_HEADER:   { background: '#E3ECFD', textColor: '#2B5BC4' },
  ROUND_GROUP_ODD:  { background: '#F1EFE8', textColor: '#444441' },
  ROUND_GROUP_EVEN: { background: '#E4E2DA', textColor: '#444441' },
  FEEDBACK_HEADER:  { background: '#FDF0DC', textColor: '#8A5300' },   // revision starts (amber)
  CHANGES_HEADER:   { background: '#EFE9FA', textColor: '#5B3FA0' },   // approval starts (lavender)
  DELIVERY_GROUP:   { background: '#2FA36B', textColor: '#FFFFFF' },
  DELIVERY_HEADER:  { background: '#DDF3E8', textColor: '#1D7A4D' },
  AUTO_GROUP:       { background: '#0F766E', textColor: '#FFFFFF' },
  AUTO_HEADER:      { background: '#0F766E', textColor: '#FFFFFF' },
  AUTO_CELL:        { background: '#EEF6F5', textColor: '#0F5F59' },
  INPUT_TEXT_COLOR: '#1A56DB',
  EVEN_ROUND_CELL_BACKGROUND: '#FAF9F6',
  CELL_BORDER_COLOR: '#ECECE8',
};

const DAILY_TRACKER_STATUS_OPTIONS = ['Editing', 'Draft Shared', 'In Revision', 'Awaiting Approval', 'Delivered'];

/**
 * Finds the row that holds the column titles (the row whose column B says "Title").
 * Works with both the old layout (titles in row 2) and the readable layout (titles in row 3).
 */
function findDailyTrackerHeaderRow(dailyTrackerSheet) {
  const rowsToSearch = Math.min(6, dailyTrackerSheet.getMaxRows());
  const topTitleCells = dailyTrackerSheet.getRange(1, DAILY_TRACKER_COLUMN.TITLE, rowsToSearch, 1).getValues();
  for (let rowIndex = 0; rowIndex < topTitleCells.length; rowIndex++) {
    if (String(topTitleCells[rowIndex][0]).trim().toLowerCase() === 'title') return rowIndex + 1;
  }
  return DAILY_TRACKER_FIRST_VIDEO_ROW - 1;
}

function findDailyTrackerFirstVideoRow(dailyTrackerSheet) {
  return findDailyTrackerHeaderRow(dailyTrackerSheet) + 1;
}

/** Tells what kind of column this is, so it gets the right colour and format. */
function getDailyTrackerColumnKind(columnNumber) {
  if (columnNumber <= DAILY_TRACKER_COLUMN.EDITOR) return 'video';
  if (columnNumber <= DAILY_TRACKER_COLUMN.FIRST_DRAFT_SHARED_DATE) return 'editing';
  if (columnNumber < DAILY_TRACKER_COLUMN.FIRST_FEEDBACK_DATE) return 'auto';          // F feedback rounds
  if (columnNumber < DAILY_TRACKER_COLUMN.STATUS) {
    return (columnNumber - DAILY_TRACKER_COLUMN.FIRST_FEEDBACK_DATE) % 2 === 0 ? 'feedback' : 'changes';
  }
  if (columnNumber === DAILY_TRACKER_COLUMN.ALLOTTED_EDIT_DAYS) return 'allotted';
  if (columnNumber <= DAILY_TRACKER_COLUMN.FINAL_DELIVERY_DATE) return 'delivery';     // status + final delivery
  return 'auto';                                                                       // AD … AI
}

function getFeedbackRoundNumber(columnNumber) {
  return Math.floor((columnNumber - DAILY_TRACKER_COLUMN.FIRST_FEEDBACK_DATE) / 2) + 1;
}

function buildDailyTrackerColumnTitles() {
  const columnTitles = ['Category', 'Title', 'Editor', 'Edit started date', 'First draft shared date', 'Feedback rounds'];
  for (let roundNumber = 1; roundNumber <= MAXIMUM_FEEDBACK_ROUNDS; roundNumber++) {
    columnTitles.push('Feedback date', 'Changes shared date');
  }
  return columnTitles.concat([
    'Status', 'Final delivery date', 'Allotted edit days', 'Edit time taken (days)',
    'Edit over / (under)', 'Revision time (days)', 'Approval time (days)',
    'Total turnaround (days)', 'Edit deadline met?',
  ]);
}

/**
 * Restyles Daily Tracker into the readable layout:
 *   Row 1 = title + hint, Row 2 = phase groups (Editing, Round 1–10, Delivery, Auto),
 *   Row 3 = column titles, Row 4+ = videos.
 * Only formatting and header text change — every video row and formula is kept.
 */
function styleDailyTrackerForReadability() {
  const dailyTrackerSheet = SpreadsheetApp.getActive().getSheetByName(DAILY_TRACKER_SHEET_NAME);

  // 1) Make room for the phase-group row (inserting rows keeps every other sheet's references correct).
  let headerRow = findDailyTrackerHeaderRow(dailyTrackerSheet);
  while (headerRow < DAILY_TRACKER_READABLE_HEADER_ROW) {
    dailyTrackerSheet.insertRowBefore(headerRow);
    headerRow++;
  }
  const phaseGroupRow = headerRow - 1;
  const firstVideoRow = headerRow + 1;
  const lastVideoRow = Math.max(dailyTrackerSheet.getLastRow(), firstVideoRow + DAILY_TRACKER_VIDEO_ROW_CAPACITY - 1);
  const numberOfVideoRows = lastVideoRow - firstVideoRow + 1;
  if (dailyTrackerSheet.getMaxRows() < lastVideoRow) {
    dailyTrackerSheet.insertRowsAfter(dailyTrackerSheet.getMaxRows(), lastVideoRow - dailyTrackerSheet.getMaxRows());
  }

  dailyTrackerSheet.setFrozenRows(0);
  dailyTrackerSheet.setFrozenColumns(0);
  dailyTrackerSheet.setHiddenGridlines(true);

  // 2) Title row and phase-group row
  const topRowsRange = dailyTrackerSheet.getRange(1, 1, headerRow, DAILY_TRACKER_LAST_COLUMN);
  topRowsRange.breakApart();
  dailyTrackerSheet.getRange(1, 1, phaseGroupRow, DAILY_TRACKER_LAST_COLUMN).clear();
  dailyTrackerSheet
    .getRange(1, 1, lastVideoRow, DAILY_TRACKER_LAST_COLUMN)
    .setFontFamily(TIMELINE_THEME.FONT_FAMILY)
    .setVerticalAlignment('middle');

  dailyTrackerSheet.getRange(1, 1)
    .setValue('Daily tracker')
    .setFontSize(16)
    .setFontWeight('bold')
    .setFontColor(TIMELINE_THEME.TITLE_TEXT_COLOR);
  dailyTrackerSheet.getRange(1, DAILY_TRACKER_COLUMN.EDIT_STARTED_DATE)
    .setValue('Blue text = type here   ·   Teal = auto-calculated (don\'t type)   ·   Colours match the Timeline   ·   Up to 10 feedback rounds')
    .setFontSize(9)
    .setFontStyle('italic')
    .setFontColor(TIMELINE_THEME.HEADER_TEXT_COLOR);

  const phaseGroupBlocks = [
    { firstColumn: 1, lastColumn: 3, label: 'Video', style: DAILY_TRACKER_THEME.VIDEO_GROUP },
    { firstColumn: 4, lastColumn: 5, label: 'Editing', style: DAILY_TRACKER_THEME.EDITING_GROUP },
    { firstColumn: 6, lastColumn: 6, label: 'Auto', style: DAILY_TRACKER_THEME.AUTO_GROUP },
  ];
  for (let roundNumber = 1; roundNumber <= MAXIMUM_FEEDBACK_ROUNDS; roundNumber++) {
    const roundFirstColumn = DAILY_TRACKER_COLUMN.FIRST_FEEDBACK_DATE + (roundNumber - 1) * 2;
    phaseGroupBlocks.push({
      firstColumn: roundFirstColumn,
      lastColumn: roundFirstColumn + 1,
      label: 'Round ' + roundNumber,
      style: roundNumber % 2 === 1 ? DAILY_TRACKER_THEME.ROUND_GROUP_ODD : DAILY_TRACKER_THEME.ROUND_GROUP_EVEN,
    });
  }
  phaseGroupBlocks.push(
    { firstColumn: 27, lastColumn: 29, label: 'Delivery', style: DAILY_TRACKER_THEME.DELIVERY_GROUP },
    { firstColumn: 30, lastColumn: 35, label: 'Auto-calculated  ·  don\'t type', style: DAILY_TRACKER_THEME.AUTO_GROUP }
  );

  phaseGroupBlocks.forEach(function (phaseGroupBlock) {
    const blockRange = dailyTrackerSheet.getRange(
      phaseGroupRow, phaseGroupBlock.firstColumn, 1, phaseGroupBlock.lastColumn - phaseGroupBlock.firstColumn + 1
    );
    if (phaseGroupBlock.lastColumn > phaseGroupBlock.firstColumn) blockRange.merge();
    blockRange
      .setValue(phaseGroupBlock.label)
      .setBackground(phaseGroupBlock.style.background)
      .setFontColor(phaseGroupBlock.style.textColor)
      .setFontSize(10)
      .setFontWeight('bold')
      .setHorizontalAlignment('center')
      .setBorder(true, true, true, true, null, null, '#FFFFFF', SpreadsheetApp.BorderStyle.SOLID_MEDIUM);
  });

  // 3) Column-title row, coloured by the phase each date starts
  const headerStyleByKind = {
    video: DAILY_TRACKER_THEME.VIDEO_HEADER,
    editing: DAILY_TRACKER_THEME.EDITING_HEADER,
    feedback: DAILY_TRACKER_THEME.FEEDBACK_HEADER,
    changes: DAILY_TRACKER_THEME.CHANGES_HEADER,
    delivery: DAILY_TRACKER_THEME.DELIVERY_HEADER,
    allotted: DAILY_TRACKER_THEME.EDITING_HEADER,
    auto: DAILY_TRACKER_THEME.AUTO_HEADER,
  };
  const headerBackgrounds = [];
  const headerTextColors = [];
  for (let columnNumber = 1; columnNumber <= DAILY_TRACKER_LAST_COLUMN; columnNumber++) {
    const headerStyle = headerStyleByKind[getDailyTrackerColumnKind(columnNumber)];
    headerBackgrounds.push(headerStyle.background);
    headerTextColors.push(headerStyle.textColor);
  }
  dailyTrackerSheet
    .getRange(headerRow, 1, 1, DAILY_TRACKER_LAST_COLUMN)
    .setValues([buildDailyTrackerColumnTitles()])
    .setBackgrounds([headerBackgrounds])
    .setFontColors([headerTextColors])
    .setFontSize(10)
    .setFontWeight('bold')
    .setHorizontalAlignment('center')
    .setWrap(true)
    .setBorder(true, true, true, true, true, null, '#FFFFFF', SpreadsheetApp.BorderStyle.SOLID);

  // 4) Video rows: blue text where you type, soft teal where it is calculated, light bands per round
  const cellBackgroundRows = [];
  const cellTextColorRows = [];
  const rowBackgrounds = [];
  const rowTextColors = [];
  for (let columnNumber = 1; columnNumber <= DAILY_TRACKER_LAST_COLUMN; columnNumber++) {
    const columnKind = getDailyTrackerColumnKind(columnNumber);
    if (columnKind === 'auto') {
      rowBackgrounds.push(DAILY_TRACKER_THEME.AUTO_CELL.background);
      rowTextColors.push(DAILY_TRACKER_THEME.AUTO_CELL.textColor);
    } else {
      const isEvenRoundColumn =
        (columnKind === 'feedback' || columnKind === 'changes') && getFeedbackRoundNumber(columnNumber) % 2 === 0;
      rowBackgrounds.push(isEvenRoundColumn ? DAILY_TRACKER_THEME.EVEN_ROUND_CELL_BACKGROUND : '#FFFFFF');
      rowTextColors.push(DAILY_TRACKER_THEME.INPUT_TEXT_COLOR);
    }
  }
  for (let rowIndex = 0; rowIndex < numberOfVideoRows; rowIndex++) {
    cellBackgroundRows.push(rowBackgrounds);
    cellTextColorRows.push(rowTextColors);
  }

  const videoRowsRange = dailyTrackerSheet.getRange(firstVideoRow, 1, numberOfVideoRows, DAILY_TRACKER_LAST_COLUMN);
  videoRowsRange
    .setBackgrounds(cellBackgroundRows)
    .setFontColors(cellTextColorRows)
    .setFontSize(10)
    .setFontWeight('normal')
    .setHorizontalAlignment('center')
    .setBorder(true, true, true, true, true, true, DAILY_TRACKER_THEME.CELL_BORDER_COLOR, SpreadsheetApp.BorderStyle.SOLID);
  dailyTrackerSheet.getRange(firstVideoRow, 1, numberOfVideoRows, DAILY_TRACKER_COLUMN.EDITOR).setHorizontalAlignment('left');
  dailyTrackerSheet.getRange(firstVideoRow, DAILY_TRACKER_COLUMN.TITLE, numberOfVideoRows, 1)
    .setWrapStrategy(SpreadsheetApp.WrapStrategy.CLIP);

  // 5) Number formats and input rules
  const dateRule = SpreadsheetApp.newDataValidation().requireDate().setAllowInvalid(false)
    .setHelpText('Type or pick a date, e.g. 24 Nov 2026').build();
  const dateColumnNumbers = [DAILY_TRACKER_COLUMN.EDIT_STARTED_DATE, DAILY_TRACKER_COLUMN.FIRST_DRAFT_SHARED_DATE,
    DAILY_TRACKER_COLUMN.FINAL_DELIVERY_DATE];
  for (let columnNumber = DAILY_TRACKER_COLUMN.FIRST_FEEDBACK_DATE; columnNumber < DAILY_TRACKER_COLUMN.STATUS; columnNumber++) {
    dateColumnNumbers.push(columnNumber);
  }
  dateColumnNumbers.forEach(function (columnNumber) {
    dailyTrackerSheet.getRange(firstVideoRow, columnNumber, numberOfVideoRows, 1)
      .setNumberFormat('dd mmm yyyy')
      .setDataValidation(dateRule);
  });

  dailyTrackerSheet.getRange(firstVideoRow, DAILY_TRACKER_COLUMN.STATUS, numberOfVideoRows, 1)
    .setDataValidation(SpreadsheetApp.newDataValidation()
      .requireValueInList(DAILY_TRACKER_STATUS_OPTIONS, true).setAllowInvalid(false).build())
    .setFontWeight('bold');
  dailyTrackerSheet.getRange(firstVideoRow, DAILY_TRACKER_COLUMN.ALLOTTED_EDIT_DAYS, numberOfVideoRows, 1)
    .setNumberFormat('0')
    .setDataValidation(SpreadsheetApp.newDataValidation()
      .requireNumberGreaterThanOrEqualTo(0).setAllowInvalid(false).build());
  dailyTrackerSheet.getRange(firstVideoRow, 6, numberOfVideoRows, 1).setNumberFormat('0');
  dailyTrackerSheet.getRange(firstVideoRow, 30, numberOfVideoRows, 5).setNumberFormat('0');
  dailyTrackerSheet.getRange(firstVideoRow, 31, numberOfVideoRows, 1).setNumberFormat('+0;-0;0').setFontWeight('bold');
  dailyTrackerSheet.getRange(firstVideoRow, 35, numberOfVideoRows, 1).setFontWeight('bold');

  // 6) Colour chips for Status, Edit over/under and Edit deadline (replaces old colour rules)
  const statusRange = dailyTrackerSheet.getRange(firstVideoRow, DAILY_TRACKER_COLUMN.STATUS, numberOfVideoRows, 1);
  const overUnderRange = dailyTrackerSheet.getRange(firstVideoRow, 31, numberOfVideoRows, 1);
  const deadlineRange = dailyTrackerSheet.getRange(firstVideoRow, 35, numberOfVideoRows, 1);

  const chipRule = function (cellText, targetRange) {
    const chipStyle = STATUS_CHIP_STYLES[cellText];
    return SpreadsheetApp.newConditionalFormatRule()
      .whenTextEqualTo(cellText)
      .setBackground(chipStyle.background)
      .setFontColor(chipStyle.textColor)
      .setRanges([targetRange])
      .build();
  };
  const conditionalColourRules = DAILY_TRACKER_STATUS_OPTIONS.map(function (statusName) {
    return chipRule(statusName, statusRange);
  });
  conditionalColourRules.push(
    chipRule('On time', deadlineRange),
    chipRule('Delayed', deadlineRange),
    SpreadsheetApp.newConditionalFormatRule().whenNumberGreaterThan(0)
      .setFontColor(STATUS_CHIP_STYLES['Delayed'].textColor).setRanges([overUnderRange]).build(),
    SpreadsheetApp.newConditionalFormatRule().whenNumberLessThanOrEqualTo(0)
      .setFontColor(STATUS_CHIP_STYLES['On time'].textColor).setRanges([overUnderRange]).build()
  );
  dailyTrackerSheet.setConditionalFormatRules(conditionalColourRules);

  // 7) Sizes and frozen panes
  dailyTrackerSheet.setColumnWidth(1, 90);
  dailyTrackerSheet.setColumnWidth(2, 240);
  dailyTrackerSheet.setColumnWidth(3, 100);
  dailyTrackerSheet.setColumnWidths(4, 2, 110);
  dailyTrackerSheet.setColumnWidth(6, 82);
  dailyTrackerSheet.setColumnWidths(DAILY_TRACKER_COLUMN.FIRST_FEEDBACK_DATE, MAXIMUM_FEEDBACK_ROUNDS * 2, 104);
  dailyTrackerSheet.setColumnWidth(DAILY_TRACKER_COLUMN.STATUS, 140);
  dailyTrackerSheet.setColumnWidth(DAILY_TRACKER_COLUMN.FINAL_DELIVERY_DATE, 110);
  dailyTrackerSheet.setColumnWidth(DAILY_TRACKER_COLUMN.ALLOTTED_EDIT_DAYS, 82);
  dailyTrackerSheet.setColumnWidths(30, 6, 96);

  dailyTrackerSheet.setRowHeight(1, 34);
  dailyTrackerSheet.setRowHeight(phaseGroupRow, 26);
  dailyTrackerSheet.setRowHeight(headerRow, 46);
  dailyTrackerSheet.setRowHeights(firstVideoRow, numberOfVideoRows, 26);

  dailyTrackerSheet.setFrozenRows(headerRow);
  dailyTrackerSheet.setFrozenColumns(DAILY_TRACKER_COLUMN.EDITOR);
}

/** One click: restyle Daily Tracker, fix the AD formula, draw Timeline + Video Summary, turn on daily refresh. */
function setUpEverythingOnce() {
  styleDailyTrackerForReadability();
  fixEditTimeTakenFormulaInDailyTracker();
  rebuildTimelineSafely();
  installDailyRefreshTrigger();
  SpreadsheetApp.getActive().toast(
    'Daily Tracker restyled, Timeline and Video Summary drawn, daily refresh on.', 'All set', 8
  );
}


// ─────────────────────────────────────────────────────────────────────────────
//  ONE-TIME FIX FOR DAILY TRACKER
// ─────────────────────────────────────────────────────────────────────────────

/**
 * The old "Edit time taken (days)" formula in column AD pointed at column R
 * (Changed shared date 6). This rewrites it to use column E (First draft shared date):
 *   Edit time taken = (First draft shared date, or today) − Edit started date
 */
function fixEditTimeTakenFormulaInDailyTracker() {
  const dailyTrackerSheet = SpreadsheetApp.getActive().getSheetByName(DAILY_TRACKER_SHEET_NAME);
  const firstVideoRow = findDailyTrackerFirstVideoRow(dailyTrackerSheet);
  const lastRowToFix = Math.max(dailyTrackerSheet.getLastRow(), firstVideoRow + DAILY_TRACKER_VIDEO_ROW_CAPACITY - 1);
  const numberOfRowsToFix = lastRowToFix - firstVideoRow + 1;

  const correctedFormulas = [];
  for (let rowNumber = firstVideoRow; rowNumber <= lastRowToFix; rowNumber++) {
    correctedFormulas.push([
      '=IF($D' + rowNumber + '="","",IF($E' + rowNumber + '<>"",$E' + rowNumber + ',TODAY())-$D' + rowNumber + ')',
    ]);
  }

  dailyTrackerSheet
    .getRange(firstVideoRow, DAILY_TRACKER_COLUMN.EDIT_TIME_TAKEN_DAYS, numberOfRowsToFix, 1)
    .setFormulas(correctedFormulas);

  SpreadsheetApp.getActive().toast('Column AD now uses First draft shared date (E).', 'Formula fixed', 5);
}


// ─────────────────────────────────────────────────────────────────────────────
//  DATE HELPERS
// ─────────────────────────────────────────────────────────────────────────────

/** Converts a sheet date to a whole-day number in the spreadsheet's time zone. Non-dates → null. */
function convertDateToDayNumber(cellValue, spreadsheetTimeZone) {
  if (!(cellValue instanceof Date) || isNaN(cellValue.getTime())) return null;
  const calendarDateText = Utilities.formatDate(cellValue, spreadsheetTimeZone, 'yyyy-MM-dd');
  const dateParts = calendarDateText.split('-').map(Number);
  return Math.round(Date.UTC(dateParts[0], dateParts[1] - 1, dateParts[2]) / MILLISECONDS_PER_DAY);
}

/** Day number → a Date at UTC midnight (use only with UTC formatting/getters). */
function convertDayNumberToUtcDate(dayNumber) {
  return new Date(dayNumber * MILLISECONDS_PER_DAY);
}

/** Day number → a Date that shows the correct calendar day when written into the sheet. */
function convertDayNumberToSheetDate(dayNumber, spreadsheetTimeZone) {
  const calendarDateText = Utilities.formatDate(convertDayNumberToUtcDate(dayNumber), 'UTC', 'yyyy-MM-dd');
  return Utilities.parseDate(calendarDateText, spreadsheetTimeZone, 'yyyy-MM-dd');
}

function isWeekendDay(dayNumber) {
  const weekdayIndex = convertDayNumberToUtcDate(dayNumber).getUTCDay(); // 0 = Sunday, 6 = Saturday
  return weekdayIndex === 0 || weekdayIndex === 6;
}


// ─────────────────────────────────────────────────────────────────────────────
//  SMALL UTILITIES
// ─────────────────────────────────────────────────────────────────────────────

function isCellInsideRange(rowNumber, columnNumber, range) {
  return rowNumber >= range.getRow() && rowNumber <= range.getLastRow() &&
         columnNumber >= range.getColumn() && columnNumber <= range.getLastColumn();
}

/** Stops titles like "=Promo" or "+New" from being treated as formulas. */
function convertToPlainText(textValue) {
  const text = String(textValue);
  return /^[=+\-@]/.test(text) ? "'" + text : text;
}
