// Pen Plotter Studio: Application state
/* =========================================================================
   2. UNIFIED APPLICATION STATE & LOCALSTORAGE
   ========================================================================= */
const FONT_STORAGE_KEY = 'plotter_custom_font_v3';
const SHEET_STORAGE_KEY = 'plotter_custom_sheet_cfg_v3';

const canvas = document.getElementById('plotterCanvas');
const ctx = canvas.getContext('2d');
const canvasStage = document.getElementById('canvasStage');
let nextObjId = 1;

const state = {
  // Main Marlin Plotter Studio State
  tool: 'select',
  drawnObjects: [],
  selectedObjId: null,
  activePen: 1,
  mediaPaths: [],
  finalPaths: [],

  media: {
    type: null, name: '', imgEl: null, imgId: 0, pen: null, svgShapes: [], svgNative: null, _svgKey: null,
    x: 20, y: 20, w: 120, h: 90, baseW: 120, aspect: 4 / 3, rotation: 0
  },

  isDrawing: false,
  currentStroke: [],
  dragStartMm: null,

  transformTarget: null,
  transformMode: null,
  transformInit: null,

  simSegs: [],
  simTotalLen: 0,
  simDist: 0,
  simRunning: false,
  simLastTs: 0,
  simRaf: null,

  padL: 38, padR: 18, padT: 26, padB: 32, pxPerMm: 2.5,

  // Custom Handwriting & Sheet Studio State
  customGlyphs: {},
  sheetCfg: {
    preset: 'full',
    chars: SHEET_PRESETS.full.chars,
    cols: 10,
    rows: 7,
    margin: 12
  }
};

const hwState = {
  open: false,
  tab: 'text',
  align: 'left',
  seed: 1337,
  textBox: { x: 35, y: 85, w: 120, h: 35 },
  baseLockedX: 28,
  baseLockedY: 185,
  lineOffsetIndex: 0,
  textNormPaths: [],
  finalPaths: [],
  parts: [[]],
  partLineRanges: [[1, 1]],
  activePart: 0,
  dragMode: null,
  dragInit: null,
  padL: 38, padR: 18, padT: 26, padB: 32, pxPerMm: 2.3,

  photoCanvasSrc: null,
  photoImgData: null,
  corners: [{ u: 0.06, v: 0.06 }, { u: 0.94, v: 0.06 }, { u: 0.94, v: 0.94 }, { u: 0.06, v: 0.94 }],
  draggingCorner: -1,
  lastExtractedPreview: [],

  touchUpChar: 'A',
  touchUpDrawing: false,
  touchUpCurStroke: [],
  touchUpStrokesPx: []
};
