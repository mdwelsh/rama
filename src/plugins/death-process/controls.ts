export const controls = {
  "parameters": [
    {
      "id": "dp-beat-tempo",
      "name": "BPM",
      "pluginId": "",
      "min": 40.0,
      "max": 220.0,
      "step": 1.0
    },
    {
      "id": "dp-mandala-speed",
      "name": "Spin",
      "pluginId": "",
      "min": 0.0,
      "max": 3.0,
      "step": 0.05
    },
    {
      "id": "dp-fold-control",
      "name": "Folds",
      "pluginId": "",
      "min": 0.0,
      "max": 5.0,
      "step": 1.0
    },
    {
      "id": "dp-arm-control",
      "name": "Arms",
      "pluginId": "",
      "min": 0.0,
      "max": 24.0,
      "step": 1.0
    },
    {
      "id": "dp-cube-speed",
      "name": "Spin",
      "pluginId": "",
      "min": 0.0,
      "max": 3.0,
      "step": 0.05
    },
    {
      "id": "dp-cube-perspective",
      "name": "4D perspective",
      "pluginId": "",
      "min": 2.2,
      "max": 6.0,
      "step": 0.1
    },
    {
      "id": "dp-cube-scale",
      "name": "Scale",
      "pluginId": "",
      "min": 0.35,
      "max": 2.5,
      "step": 0.05
    },
    {
      "id": "dp-spectrum-gain",
      "name": "Gain",
      "pluginId": "",
      "min": 0.5,
      "max": 2.5,
      "step": 0.05
    },
    {
      "id": "dp-spectrum-glitch",
      "name": "Glitch",
      "pluginId": "",
      "min": 0.0,
      "max": 2.0,
      "step": 0.05
    },
    {
      "id": "dp-terrain-height",
      "name": "Relief",
      "pluginId": "",
      "min": 0.25,
      "max": 1.8,
      "step": 0.05
    },
    {
      "id": "dp-terrain-speed",
      "name": "Flight speed",
      "pluginId": "",
      "min": 0.25,
      "max": 2.5,
      "step": 0.05
    },
    {
      "id": "dp-terrain-density",
      "name": "Mesh density",
      "pluginId": "",
      "min": 0.5,
      "max": 4.8,
      "step": 0.05
    },
    {
      "id": "dp-terrain-smoothing",
      "name": "Smoothing",
      "pluginId": "",
      "min": 0.0,
      "max": 1.0,
      "step": 0.05
    },
    {
      "id": "dp-terrain-windows",
      "name": "Window density",
      "pluginId": "",
      "min": 0.0,
      "max": 1.0,
      "step": 0.005
    },
    {
      "id": "dp-dmg-size",
      "name": "Font size",
      "pluginId": "",
      "min": 10.0,
      "max": 120.0,
      "step": 1.0
    },
    {
      "id": "dp-dmg-speed",
      "name": "Scan speed",
      "pluginId": "",
      "min": 2.0,
      "max": 45.0,
      "step": 0.5
    },
    {
      "id": "dp-dmg-jitter",
      "name": "Jitter / flicker",
      "pluginId": "",
      "min": 0.0,
      "max": 1.0,
      "step": 0.02
    }
  ],
  "numericDefaults": {
    "dp-beat-tempo": 90.0,
    "dp-mandala-speed": 1.0,
    "dp-fold-control": 3.0,
    "dp-arm-control": 8.0,
    "dp-cube-speed": 1.0,
    "dp-cube-perspective": 3.7,
    "dp-cube-scale": 1.0,
    "dp-spectrum-gain": 1.15,
    "dp-spectrum-glitch": 1.25,
    "dp-terrain-height": 1.0,
    "dp-terrain-speed": 1.0,
    "dp-terrain-density": 1.0,
    "dp-terrain-smoothing": 0.0,
    "dp-terrain-windows": 0.45,
    "dp-dmg-size": 100.0,
    "dp-dmg-speed": 18.5,
    "dp-dmg-jitter": 0.38
  },
  "defaults": {
    "dp-beat-pulse": false,
    "dp-audio-sync": true,
    "dp-auto-arms": true,
    "dp-mandala-wire": true,
    "dp-mandala-surface": true,
    "dp-mandala-light": true,
    "dp-mandala-glitch": true,
    "dp-cube-plane": "xw",
    "dp-cube-surface": false,
    "dp-cube-glow": true,
    "dp-cube-double": true,
    "dp-cube-zoom": false,
    "dp-cube-morph": true,
    "dp-cube-glitch": true,
    "dp-spectrum-mirror": true,
    "dp-terrain-direction": "present",
    "dp-terrain-geometry": "mesh",
    "dp-terrain-surface": false,
    "dp-terrain-glitch": false,
    "dp-dmg-font": "geo",
    "dp-dmg-text": "-dmg"
  },
  "controlsHtml": "<div class=\"plugin-controls\"><label><input id=\"dp-beat-pulse\" type=\"checkbox\"> Beat pulse</label><label><input id=\"dp-audio-sync\" type=\"checkbox\" checked> Audio sync</label><label>BPM <input id=\"dp-beat-tempo\" type=\"range\" min=\"40\" max=\"220\" step=\"1\" value=\"90\"><output for=\"dp-beat-tempo\">90</output></label><label>Spin <input id=\"dp-mandala-speed\" type=\"range\" min=\"0\" max=\"3\" step=\"0.05\" value=\"1\"><output for=\"dp-mandala-speed\">1\u00d7</output></label><label>Folds <input id=\"dp-fold-control\" type=\"range\" min=\"0\" max=\"5\" step=\"1\" value=\"3\"><output for=\"dp-fold-control\">3</output></label><label>Arms <input id=\"dp-arm-control\" type=\"range\" min=\"0\" max=\"24\" step=\"1\" value=\"8\"><output for=\"dp-arm-control\">Auto</output></label><label><input id=\"dp-auto-arms\" type=\"checkbox\" checked> Auto arms</label><label><input id=\"dp-mandala-wire\" type=\"checkbox\" checked> Wireframe</label><label><input id=\"dp-mandala-surface\" type=\"checkbox\" checked> Shading</label><label><input id=\"dp-mandala-light\" type=\"checkbox\" checked> Surface fade</label><label><input id=\"dp-mandala-glitch\" type=\"checkbox\" checked> Glitches</label><label>Spin <input id=\"dp-cube-speed\" type=\"range\" min=\"0\" max=\"3\" step=\"0.05\" value=\"1\"><output for=\"dp-cube-speed\">1\u00d7</output></label><label>4D perspective <input id=\"dp-cube-perspective\" type=\"range\" min=\"2.2\" max=\"6\" step=\"0.1\" value=\"3.7\"><output for=\"dp-cube-perspective\">3.7</output></label><label>Scale <input id=\"dp-cube-scale\" type=\"range\" min=\"0.35\" max=\"2.5\" step=\"0.05\" value=\"1\"><output for=\"dp-cube-scale\">1\u00d7</output></label><label>Primary plane <select id=\"dp-cube-plane\"><option value=\"xw\">X\u2013W</option><option value=\"xy\">X\u2013Y</option></select></label><label><input id=\"dp-cube-surface\" type=\"checkbox\"> Shading</label><label><input id=\"dp-cube-glow\" type=\"checkbox\" checked> Laser glow</label><label><input id=\"dp-cube-double\" type=\"checkbox\" checked> Echo lines</label><label><input id=\"dp-cube-zoom\" type=\"checkbox\"> Zoom LFO</label><label><input id=\"dp-cube-morph\" type=\"checkbox\" checked> Morph</label><label><input id=\"dp-cube-glitch\" type=\"checkbox\" checked> Glitches</label><label>Gain <input id=\"dp-spectrum-gain\" type=\"range\" min=\"0.5\" max=\"2.5\" step=\"0.05\" value=\"1.15\"><output for=\"dp-spectrum-gain\">1.15\u00d7</output></label><label>Glitch <input id=\"dp-spectrum-glitch\" type=\"range\" min=\"0\" max=\"2\" step=\"0.05\" value=\"1.25\"><output for=\"dp-spectrum-glitch\">1.25\u00d7</output></label><label><input id=\"dp-spectrum-mirror\" type=\"checkbox\" checked> Mirror</label><label>Relief <input id=\"dp-terrain-height\" type=\"range\" min=\"0.25\" max=\"1.8\" step=\"0.05\" value=\"1\"><output for=\"dp-terrain-height\">1\u00d7</output></label><label>Flight speed <input id=\"dp-terrain-speed\" type=\"range\" min=\"0.25\" max=\"2.5\" step=\"0.05\" value=\"1\"><output for=\"dp-terrain-speed\">1\u00d7</output></label><label>Mesh density <input id=\"dp-terrain-density\" type=\"range\" min=\"0.5\" max=\"4.8\" step=\"0.05\" value=\"1\"><output for=\"dp-terrain-density\">1\u00d7</output></label><label>Smoothing <input id=\"dp-terrain-smoothing\" type=\"range\" min=\"0\" max=\"1\" step=\"0.05\" value=\"0\"><output for=\"dp-terrain-smoothing\">0%</output></label><label>Direction <select id=\"dp-terrain-direction\">\n        <option value=\"history\">Into history</option>\n        <option value=\"present\" selected>Toward present</option>\n        <option value=\"right\">Right</option>\n        <option value=\"left\">Left</option>\n      </select></label><label>Geometry <select id=\"dp-terrain-geometry\"><option value=\"mesh\">Wiremesh</option><option value=\"towers\">Skyscrapers</option><option value=\"city\">City Lights</option></select></label><label>Window density <input id=\"dp-terrain-windows\" type=\"range\" min=\"0\" max=\"1\" step=\"0.005\" value=\"0.45\"><output for=\"dp-terrain-windows\">45%</output></label><label><input id=\"dp-terrain-surface\" type=\"checkbox\"> Shading</label><label><input id=\"dp-terrain-glitch\" type=\"checkbox\"> Glitches</label><label>Font <select id=\"dp-dmg-font\">\n        <option value=\"geo\">Geo</option>\n        <option value=\"sixtyfour\">Sixtyfour</option>\n        <option value=\"tiny5\">Tiny5</option>\n        <option value=\"cute\">Cute Font</option>\n        <option value=\"zen\">Zen Dots</option>\n        <option value=\"anta\">Anta</option>\n        <option value=\"silkscreen\">Silkscreen</option>\n        <option value=\"monomaniac\">Monomaniac One</option>\n        <option value=\"pressstart\">Press Start 2P</option>\n        <option value=\"bungee\">Bungee Hairline</option>\n        <option value=\"doto\">Doto</option>\n      </select></label><label>Text <textarea id=\"dp-dmg-text\" rows=\"2\" spellcheck=\"false\" aria-description=\"Up to five lines\">-dmg</textarea></label><label>Font size <input id=\"dp-dmg-size\" type=\"range\" min=\"10\" max=\"120\" step=\"1\" value=\"100\"><output for=\"dp-dmg-size\">100%</output></label><label>Scan speed <input id=\"dp-dmg-speed\" type=\"range\" min=\"2\" max=\"45\" step=\"0.5\" value=\"18.5\"><output for=\"dp-dmg-speed\">18.5 Hz</output></label><label>Jitter / flicker <input id=\"dp-dmg-jitter\" type=\"range\" min=\"0\" max=\"1\" step=\"0.02\" value=\"0.38\"><output for=\"dp-dmg-jitter\">38%</output></label></div>"
};
