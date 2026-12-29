// Pen Plotter Studio: default settings for your plotter.
// Change these to match your machine. Anything changed in the app itself is saved in the
// browser and wins over this file. The app can also make this file for you:
// Settings > Saving and backup > Download my config.js
window.PLOTTER_CONFIG = {
  language: "auto",       // auto, en, nl, de, fr, es

  // Bed and paper (mm)
  bedX: 220,
  bedY: 246,
  offX: 0,                // paper offset
  offY: 0,

  // Home position, and whether the drawing runs towards negative Y
  homeX: 218,
  homeY: -246,
  invertY: true,
  g92: true,              // tell the plotter it is at Home when a file starts

  // Pen servo (M280)
  servoPin: 1,
  penUp: 95,
  penDown: 65,
  delay: 100,             // wait after moving the pen (ms)

  // Speed (mm/min)
  drawF: 4500,
  travelF: 5500,

  // Sharp corners: "lift" or "stop"
  corners: true,
  cornerMode: "lift",
  cornerAngle: 45,

  // Several pen colours: "files" makes one file per colour, "pause" makes one file with pauses
  multicolor: false,
  colorMode: "files",
  pens: [                 // drawn in this order; n is an optional name
    { id: 1, c: "#17181c", n: "" },
    { id: 2, c: "#d3222a", n: "" },
    { id: 3, c: "#1f4fd8", n: "" },
    { id: 4, c: "#13803c", n: "" }
  ],

  // Music at the end (steps per mm come from M92 in Marlin)
  music: true,
  stepsX: 80,
  stepsY: 80
};
