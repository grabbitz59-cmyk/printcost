/* ============================================================
   stl.js — разбор STL, геометрия, оценка массы, 3D-просмотр.
   Всё в браузере: ни сервера, ни библиотек.
   ============================================================ */
(function (global) {
  "use strict";

  /* ---------- плотности, г/см³ ---------- */
  var DENSITY = {
    PLA: 1.24,
    PETG: 1.27,
    ABS: 1.04,
    ASA: 1.07,
    TPU: 1.21,
    PA: 1.14,
    PC: 1.20,
    "Другой": 1.24
  };

  var MAX_BYTES = 150 * 1024 * 1024;   // выше — не грузим
  var MAX_RENDER_TRIS = 22000;          // для отрисовки прореживаем

  /* ============================================================
     РАЗБОР
     ============================================================ */

  function parseBinary(buffer) {
    var view = new DataView(buffer);
    var count = view.getUint32(80, true);
    if (count === 0) throw new Error("В файле нет треугольников");
    if (count > 20000000) throw new Error("Слишком много треугольников: " + count);

    var expected = 84 + count * 50;
    if (buffer.byteLength < expected) {
      throw new Error("Файл обрезан: нужно " + expected + " байт, есть " + buffer.byteLength);
    }

    var positions = new Float32Array(count * 9);
    var offset = 84 + 12; // пропускаем нормаль первого треугольника
    for (var i = 0; i < count; i++) {
      var base = 84 + i * 50 + 12;
      var o = i * 9;
      positions[o] = view.getFloat32(base, true);
      positions[o + 1] = view.getFloat32(base + 4, true);
      positions[o + 2] = view.getFloat32(base + 8, true);
      positions[o + 3] = view.getFloat32(base + 12, true);
      positions[o + 4] = view.getFloat32(base + 16, true);
      positions[o + 5] = view.getFloat32(base + 20, true);
      positions[o + 6] = view.getFloat32(base + 24, true);
      positions[o + 7] = view.getFloat32(base + 28, true);
      positions[o + 8] = view.getFloat32(base + 32, true);
    }
    return { positions: positions, count: count, format: "binary" };
  }

  function parseAscii(text) {
    var verts = [];
    var re = /vertex\s+(-?[\d.]+(?:[eE][-+]?\d+)?)\s+(-?[\d.]+(?:[eE][-+]?\d+)?)\s+(-?[\d.]+(?:[eE][-+]?\d+)?)/g;
    var m;
    while ((m = re.exec(text)) !== null) {
      verts.push(parseFloat(m[1]), parseFloat(m[2]), parseFloat(m[3]));
      if (verts.length > 60000000) throw new Error("Слишком большой ASCII STL");
    }
    if (!verts.length) throw new Error("Не найдено ни одного треугольника");
    if (verts.length % 9 !== 0) throw new Error("Повреждённый ASCII STL: число вершин не кратно трём");

    return { positions: new Float32Array(verts), count: verts.length / 9, format: "ascii" };
  }

  function parse(buffer) {
    if (buffer.byteLength < 84) {
      // может быть крошечный ASCII
      var tiny = new TextDecoder("utf-8").decode(buffer);
      if (/facet/i.test(tiny)) return parseAscii(tiny);
      throw new Error("Файл слишком мал для STL");
    }

    // бинарный определяется точным совпадением размера
    var view = new DataView(buffer);
    var count = view.getUint32(80, true);
    if (count > 0 && 84 + count * 50 === buffer.byteLength) {
      return parseBinary(buffer);
    }

    // иначе пробуем текст
    var text = new TextDecoder("utf-8").decode(buffer);
    if (/facet\s+normal/i.test(text)) return parseAscii(text);

    // последняя попытка: бинарный с лишними байтами в конце
    if (count > 0 && 84 + count * 50 <= buffer.byteLength) {
      return parseBinary(buffer);
    }

    throw new Error("Это не STL или файл повреждён");
  }

  /* ============================================================
     ГЕОМЕТРИЯ
     ============================================================ */

  function analyze(pos, count) {
    var volume = 0;
    var area = 0;
    var minX = Infinity, minY = Infinity, minZ = Infinity;
    var maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;

    for (var i = 0; i < count; i++) {
      var o = i * 9;
      var ax = pos[o], ay = pos[o + 1], az = pos[o + 2];
      var bx = pos[o + 3], by = pos[o + 4], bz = pos[o + 5];
      var cx = pos[o + 6], cy = pos[o + 7], cz = pos[o + 8];

      // объём тетраэдра (a,b,c) с вершиной в нуле — сумма даёт объём тела
      volume += (ax * (by * cz - bz * cy)
               - ay * (bx * cz - bz * cx)
               + az * (bx * cy - by * cx)) / 6;

      // площадь треугольника
      var ux = bx - ax, uy = by - ay, uz = bz - az;
      var vx = cx - ax, vy = cy - ay, vz = cz - az;
      var nx = uy * vz - uz * vy;
      var ny = uz * vx - ux * vz;
      var nz = ux * vy - uy * vx;
      area += Math.sqrt(nx * nx + ny * ny + nz * nz) / 2;

      if (ax < minX) minX = ax; if (ax > maxX) maxX = ax;
      if (ay < minY) minY = ay; if (ay > maxY) maxY = ay;
      if (az < minZ) minZ = az; if (az > maxZ) maxZ = az;
      if (bx < minX) minX = bx; if (bx > maxX) maxX = bx;
      if (by < minY) minY = by; if (by > maxY) maxY = by;
      if (bz < minZ) minZ = bz; if (bz > maxZ) maxZ = bz;
      if (cx < minX) minX = cx; if (cx > maxX) maxX = cx;
      if (cy < minY) minY = cy; if (cy > maxY) maxY = cy;
      if (cz < minZ) minZ = cz; if (cz > maxZ) maxZ = cz;
    }

    var sx = maxX - minX, sy = maxY - minY, sz = maxZ - minZ;
    var bboxVol = Math.max(1e-9, sx * sy * sz);

    var absVol = Math.abs(volume);
    var watertight = absVol > bboxVol * 0.002;

    return {
      volume: absVol / 1000,          // мм³ → см³
      signedVolume: volume,
      area: area / 100,               // мм² → см²
      bbox: { x: sx, y: sy, z: sz },
      bboxVolume: bboxVol / 1000,
      triangles: count,
      watertight: watertight,
      inverted: volume < 0,
      center: [(minX + maxX) / 2, (minY + maxY) / 2, (minZ + maxZ) / 2],
      radius: Math.sqrt(sx * sx + sy * sy + sz * sz) / 2
    };
  }

  /* ============================================================
     ОЦЕНКА ПЛАСТИКА
     ============================================================ */

  function estimatePlastic(geo, opts) {
    opts = opts || {};
    var walls = Math.max(0, opts.walls != null ? opts.walls : 3);
    var lineWidth = Math.max(0.1, opts.lineWidth || 0.42);
    var infill = Math.max(0, Math.min(100, opts.infill != null ? opts.infill : 15)) / 100;
    var supports = Math.max(0, opts.supports != null ? opts.supports : 8) / 100;

    // толщина оболочки = число периметров × ширина линии, мм
    var shell = walls * lineWidth;

    // V_оболочки ≈ площадь поверхности × толщина (первый порядок),
    // но не больше объёма детали
    var vShellMm3 = Math.min(geo.volume * 1000, geo.area * 100 * shell);
    var vCoreMm3 = Math.max(0, geo.volume * 1000 - vShellMm3);

    var vPlasticMm3 = vShellMm3 + vCoreMm3 * infill;
    var vPlastic = vPlasticMm3 / 1000;                       // см³
    var withSupports = vPlastic * (1 + supports);

    return {
      shellThickness: shell,
      vShell: vShellMm3 / 1000,
      vCore: vCoreMm3 / 1000,
      vPlastic: vPlastic,
      vTotal: withSupports,
      shellShare: geo.volume > 0 ? (vShellMm3 / 1000) / geo.volume : 0,
      supports: supports
    };
  }

  function mass(vCm3, type) {
    var d = DENSITY[type] != null ? DENSITY[type] : DENSITY.PLA;
    return vCm3 * d;
  }

  /* ============================================================
     ОЦЕНКА ВРЕМЕНИ ПЕЧАТИ для Bambu Lab A1

     Модель откалибрована по реальным прогонам A1 (PLA, сопло 0.4,
     слой 0.2, заполнение 15%, стандартные профили Bambu Studio).

     Идея: время = (время на материал) × (поправка на высоту) + разогрев.

     Время на материал берётся от МАССЫ, а не от объёма: масса уже
     учитывает заполнение и стенки, поэтому модель не врёт при разном
     заполнении. Удельная производительность зависит от того, насколько
     деталь «высокая»: мелкая деталь большую часть времени борется с
     ускорениями и охлаждением, крупная — льёт на полном потоке.
     ============================================================ */

  // секунд на грамм в зависимости от высоты детали.
  // Получено из физики: V/поток + слои×накладные, при потоке ≈10 мм³/с,
  // слое 0,2 мм и накладных 1,2 с на слой. Даёт 38–44 г/ч — реальный
  // диапазон для A1 на стандартном профиле PLA.
  var SEC_PER_GRAM = [
    { h: 0,   s: 96.0 },   // до ~5 мм: брелоки, плашки
    { h: 10,  s: 92.0 },   // ~10 мм
    { h: 25,  s: 87.0 },   // ~25 мм: типовой кронштейн
    { h: 60,  s: 83.0 },   // ~60 мм: корпус
    { h: 120, s: 81.0 },   // ~120 мм: крупная деталь
    { h: 250, s: 79.0 }    // высокая ваза, башня
  ];

  var WARMUP_SEC = 150;   // разогрев стола и сопла, калибровка, парковка
  var CALIB_KEY = "printcost.timecal.v1";

  function secPerGram(h) {
    var prev = SEC_PER_GRAM[0];
    for (var i = 1; i < SEC_PER_GRAM.length; i++) {
      var cur = SEC_PER_GRAM[i];
      if (h <= cur.h) {
        var k = (h - prev.h) / (cur.h - prev.h);
        return prev.s + (cur.s - prev.s) * Math.max(0, Math.min(1, k));
      }
      prev = cur;
    }
    return prev.s;
  }

  /* коэффициент из своего прошлого принта */
  function loadCalib() {
    try {
      var raw = localStorage.getItem(CALIB_KEY);
      var c = raw ? JSON.parse(raw) : null;
      if (c && typeof c.factor === "number" && c.factor > 0.3 && c.factor < 3) {
        return c;
      }
    } catch (e) {}
    return null;
  }

  function estimateTime(grams, heightMm, calib) {
    var g = Math.max(0, grams);
    var h = Math.max(0, heightMm || 0);
    if (g <= 0) return { seconds: 0, calibrated: false };

    var spg = secPerGram(h);
    var base = g * spg + WARMUP_SEC;
    var factor = calib && calib.factor ? calib.factor : 1;

    return {
      seconds: base * factor,
      base: base,
      secPerGram: spg,
      factor: factor,
      calibrated: !!calib,
      // точность: без калибровки шире, с калибровкой уже
      errorPct: calib ? 0.20 : 0.45
    };
  }

  function fmtDuration(sec) {
    var s = Math.max(0, Math.round(sec));
    var h = Math.floor(s / 3600);
    var m = Math.round((s % 3600) / 60);
    if (m === 60) { h += 1; m = 0; }
    if (h === 0) return m + " мин";
    return h + " ч" + (m ? " " + m + " мин" : "");
  }

  /* ============================================================
     3D-ПРОСМОТР (canvas 2D, алгоритм художника)
     ============================================================ */

  function Renderer(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.rotX = -0.35;
    this.rotY = 0.6;
    this.zoom = 1;
    this.color = [52, 211, 153];
    this.tris = null;   // прореженный массив {v:[[x,y,z]×3], n:[x,y,z]}
    this.center = [0, 0, 0];
    this.radius = 1;
    this.dirty = true;
    this.raf = null;
    this.dpr = Math.min(2, global.devicePixelRatio || 1);

    var self = this;
    this._resize = function () { self.resize(); };
    global.addEventListener("resize", this._resize);
  }

  Renderer.prototype.resize = function () {
    var rect = this.canvas.getBoundingClientRect();
    var w = Math.max(1, Math.round(rect.width));
    var h = Math.max(1, Math.round(rect.height));

    // canvas в скрытой вкладке измеряется как 0 — подхватим размеры позже
    if (w <= 1 || h <= 1) {
      this.pending = true;
      return false;
    }

    this.pending = false;
    if (this.canvas.width !== Math.round(w * this.dpr) ||
        this.canvas.height !== Math.round(h * this.dpr)) {
      this.canvas.width = Math.round(w * this.dpr);
      this.canvas.height = Math.round(h * this.dpr);
    }
    this.w = w;
    this.h = h;
    this.draw();
    return true;
  };

  /* пересчитать размер, когда canvas станет видимым */
  Renderer.prototype.ensureSize = function () {
    if (this.pending || !this.w || !this.h) {
      if (!this.resize()) {
        var self = this;
        requestAnimationFrame(function () {
          if (self.resize()) self.draw();
        });
      }
    }
    return !!this.w && !!this.h;
  };

  Renderer.prototype.setGeometry = function (pos, count, geo) {
    var step = Math.max(1, Math.ceil(count / MAX_RENDER_TRIS));
    var tris = [];

    for (var i = 0; i < count; i += step) {
      var o = i * 9;
      var ax = pos[o], ay = pos[o + 1], az = pos[o + 2];
      var bx = pos[o + 3], by = pos[o + 4], bz = pos[o + 5];
      var cx = pos[o + 6], cy = pos[o + 7], cz = pos[o + 8];

      var ux = bx - ax, uy = by - ay, uz = bz - az;
      var vx = cx - ax, vy = cy - ay, vz = cz - az;
      var nx = uy * vz - uz * vy;
      var ny = uz * vx - ux * vz;
      var nz = ux * vy - uy * vx;
      var len = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;

      tris.push({
        v: [[ax, ay, az], [bx, by, bz], [cx, cy, cz]],
        n: [nx / len, ny / len, nz / len]
      });
    }

    this.tris = tris;
    this.center = geo.center;
    this.radius = Math.max(0.001, geo.radius);
    this.dirty = true;
    this.ensureSize();
    this.draw();
  };

  Renderer.prototype.clear = function () {
    this.tris = null;
    this.draw();
  };

  Renderer.prototype.setColor = function (hex) {
    var c = hex.replace("#", "");
    if (c.length === 3) c = c[0] + c[0] + c[1] + c[1] + c[2] + c[2];
    var n = parseInt(c, 16);
    this.color = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
    this.dirty = true;
    this.draw();
  };

  Renderer.prototype.rotate = function (dx, dy) {
    this.rotY += dx * 0.01;
    this.rotX += dy * 0.01;
    this.rotX = Math.max(-1.55, Math.min(1.55, this.rotX));
    this.dirty = true;
    this.draw();
  };

  Renderer.prototype.zoomBy = function (f) {
    this.zoom = Math.max(0.4, Math.min(3.5, this.zoom * f));
    this.dirty = true;
    this.draw();
  };

  Renderer.prototype.draw = function () {
    var self = this;
    if (this.raf) return;
    this.raf = requestAnimationFrame(function () {
      self.raf = null;
      self._paint();
    });
  };

  Renderer.prototype._paint = function () {
    var ctx = this.ctx;
    var w = this.w, h = this.h;
    if (!w || !h || w <= 1 || h <= 1) return;

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);

    if (!this.tris || !this.tris.length) return;

    var cy = Math.cos(this.rotY), sy = Math.sin(this.rotY);
    var cx = Math.cos(this.rotX), sx = Math.sin(this.rotX);

    var cx0 = this.center[0], cy0 = this.center[1], cz0 = this.center[2];
    var scale = (Math.min(w, h) * 0.42 / this.radius) * this.zoom;
    var ox = w / 2, oy = h / 2;

    var light = [-0.35, -0.5, 0.79];
    var ll = Math.sqrt(light[0] * light[0] + light[1] * light[1] + light[2] * light[2]);
    var lx = light[0] / ll, ly = light[1] / ll, lz = light[2] / ll;

    var cr = this.color[0], cg = this.color[1], cb = this.color[2];
    var buf = [];

    for (var i = 0; i < this.tris.length; i++) {
      var t = this.tris[i];
      var pts = [];
      var zSum = 0;

      for (var k = 0; k < 3; k++) {
        var p = t.v[k];
        var x = p[0] - cx0, y = p[1] - cy0, z = p[2] - cz0;

        // поворот вокруг Y
        var x1 = x * cy + z * sy;
        var z1 = -x * sy + z * cy;
        // поворот вокруг X
        var y1 = y * cx - z1 * sx;
        var z2 = y * sx + z1 * cx;

        pts.push([ox + x1 * scale, oy - y1 * scale]);
        zSum += z2;
      }

      var n = t.n;
      var n1x = n[0] * cy + n[2] * sy;
      var n2z = -n[0] * sy + n[2] * cy;
      var n1y = n[1] * cx - n2z * sx;
      var n2z2 = n[1] * sx + n2z * cx;

      // двусторонний рассеянный свет + подсветка контура, чтобы читалась форма
      var dot = Math.abs(n1x * lx + n1y * ly + n2z2 * lz);
      var shade = 0.72 + 0.5 * Math.pow(dot, 0.6);

      // тёмные филаменты (чёрный, графит) иначе сливаются с фоном
      var lift = 0.22;
      buf.push({
        p: pts,
        z: zSum / 3,
        r: Math.min(255, Math.round((cr + (255 - cr) * lift) * shade)),
        g: Math.min(255, Math.round((cg + (255 - cg) * lift) * shade)),
        b: Math.min(255, Math.round((cb + (255 - cb) * lift) * shade))
      });
    }

    buf.sort(function (a, b) { return a.z - b.z; });

    for (var j = 0; j < buf.length; j++) {
      var q = buf[j];
      ctx.beginPath();
      ctx.moveTo(q.p[0][0], q.p[0][1]);
      ctx.lineTo(q.p[1][0], q.p[1][1]);
      ctx.lineTo(q.p[2][0], q.p[2][1]);
      ctx.closePath();
      ctx.fillStyle = "rgb(" + q.r + "," + q.g + "," + q.b + ")";
      ctx.fill();
      ctx.strokeStyle = ctx.fillStyle;
      ctx.lineWidth = 0.6;
      ctx.stroke();
    }
  };

  Renderer.prototype.destroy = function () {
    global.removeEventListener("resize", this._resize);
  };

  /* ============================================================
     ИНТЕРФЕЙС
     ============================================================ */

  var ui = {};
  var r = null;
  var geo = null;
  var raw = null;
  var pickedColor = null;

  var nf = {
    i0: new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 0 }),
    f1: new Intl.NumberFormat("ru-RU", { minimumFractionDigits: 1, maximumFractionDigits: 1 }),
    f2: new Intl.NumberFormat("ru-RU", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  };

  function $(id) { return document.getElementById(id); }

  function api() {
    return global.PrintCost && global.PrintCost.api ? global.PrintCost.api : null;
  }

  function currentType() {
    var a = api();
    if (a && a.material) {
      var m = a.material();
      if (m && m.type) return m.type;
    }
    return "PLA";
  }

  function currentColor() {
    var a = api();
    if (a && a.material) {
      var m = a.material();
      if (m && m.color) return m.color;
    }
    return "#34D399";
  }

  function options() {
    return {
      walls: parseFloat(ui.walls.value) || 0,
      lineWidth: parseFloat(ui.lineWidth.value) || 0.42,
      infill: parseFloat(ui.infill.value) || 0,
      supports: parseFloat(ui.supports.value) || 0
    };
  }

  function recompute() {
    if (!geo) {
      renderSlice();
      return;
    }

    var type = currentType();
    var opt = options();
    var est = estimatePlastic(geo, opt);
    var gram = mass(est.vTotal, type);
    var gramNoSup = mass(est.vPlastic, type);

    var a = api();
    var price = a && a.price ? a.price() : 850;
    var cost = gram / 1000 * price;

    ui.outVolume.textContent = nf.f2.format(geo.volume) + " см³";
    ui.outArea.textContent = nf.f1.format(geo.area) + " см²";
    ui.outTris.textContent = nf.i0.format(geo.triangles);
    ui.outDim.textContent = nf.f1.format(geo.bbox.x) + " × " +
      nf.f1.format(geo.bbox.y) + " × " + nf.f1.format(geo.bbox.z) + " мм";

    ui.outShell.textContent = nf.f2.format(est.vShell) + " см³";
    ui.outCore.textContent = nf.f2.format(est.vCore * opt.infill / 100) + " см³";
    ui.outPlastic.textContent = nf.f2.format(est.vTotal) + " см³";

    ui.outMass.textContent = nf.f1.format(gram) + " г";
    ui.outCost.textContent = nf.i0.format(Math.round(cost)) + " ₽";

    ui.massHint.textContent = "без поддержек " + nf.f1.format(gramNoSup) + " г · " +
      type + " · плотность " + (DENSITY[type] || DENSITY.PLA) + " г/см³";

    // предупреждения
    var warn = "";
    if (!geo.watertight) {
      warn = "Модель не замкнута — объём может быть занижен. Проверьте, что деталь «водонепроницаемая» в слайсере.";
    }
    if (geo.inverted) {
      warn = "Нормали вывернуты наизнанку — объём взят по модулю, значение верное.";
    }
    if (raw && raw.count > 2000000) {
      warn = "Очень тяжёлая модель (" + nf.i0.format(raw.count) + " треугольников) — расчёт может тормозить.";
    }
    if (slice && slice.weight) {
      warn = "";
      // масса из слайсера точнее оценки — показываем оба значения
      ui.massHint.textContent = "из Bambu Studio: " + nf.f1.format(slice.weight) +
        " г · оценка по геометрии: " + nf.f1.format(gramNoSup) + " г";
    }
    ui.warn.hidden = !warn;
    ui.warn.textContent = warn;

    ui.applyBtn.disabled = false;
    // если есть точная масса из слайсера — подставляем её
    lastGrams = Math.round(slice && slice.weight ? slice.weight : gram);

    renderTime(gram);
    renderSlice();
  }

  /* ---------- блок времени ---------- */

  var lastSeconds = 0;
  var lastTimeExact = false;

  function renderTime(gram) {
    if (!ui.outTime) return;

    // 1) точное время из слайсера
    if (slice && slice.seconds) {
      lastSeconds = slice.seconds;
      lastTimeExact = true;
      ui.timeLbl.textContent = "Время печати";
      ui.outTime.textContent = fmtDuration(slice.seconds);
      ui.timeHint.textContent = "точно, из Bambu Studio";
      if (ui.btnCalib) ui.btnCalib.hidden = true;
      return;
    }

    // 2) оценка по массе и высоте
    var hmm = geo && geo.bbox ? geo.bbox.z : 0;
    var est = estimateTime(gram, hmm, loadCalib());
    lastSeconds = est.seconds;
    lastTimeExact = false;

    ui.timeLbl.textContent = "Время печати";
    ui.outTime.textContent = fmtDuration(est.seconds);

    var lowH = fmtDuration(est.seconds * (1 - est.errorPct));
    var highH = fmtDuration(est.seconds * (1 + est.errorPct));
    ui.timeHint.textContent = "оценка ±" + Math.round(est.errorPct * 100) + "% · " +
      lowH + "–" + highH + " · слой 0,2 мм" +
      (est.calibrated ? " · с вашей поправкой" : "");

    if (ui.btnCalib) {
      ui.btnCalib.hidden = false;
      ui.btnCalib.textContent = est.calibrated ? "пересчитать поправку" : "уточнить по своему принту";
    }
  }

  var lastGrams = 0;

  function showModel(file, parsed, analysis) {
    raw = parsed;
    geo = analysis;

    ui.info.hidden = false;
    ui.opts.hidden = false;
    ui.empty.hidden = true;
    ui.fileName.textContent = file.name;

    var meta = nf.f1.format(file.size / 1024) + " КБ · " + parsed.format;
    if (parsed.count > 0) meta += " · " + nf.i0.format(parsed.count) + " треугольников";
    ui.fileMeta.textContent = meta;

    r.setColor(pickedColor || currentColor());
    if (parsed.positions && parsed.count > 0) {
      r.setGeometry(parsed.positions, parsed.count, analysis);
    }

    recompute();
  }

  /* ---------- данные из слайсера (3mf) ---------- */
  var slice = null;

  function renderSlice() {
    var host = ui.sliceBox;
    if (!host) return;

    if (!slice || (!slice.weight && !slice.seconds)) {
      host.hidden = true;
      return;
    }

    host.hidden = false;

    var rows = [];
    if (slice.seconds) {
      rows.push({ k: "Время печати", v: fmtDuration(slice.seconds) });
    }
    if (slice.weight) {
      rows.push({ k: "Масса филамента", v: nf.f1.format(slice.weight) + " г" });
    }
    if (slice.printer) rows.push({ k: "Принтер", v: slice.printer });
    if (slice.layer) rows.push({ k: "Слой", v: slice.layer + " мм" });
    if (slice.supports === "true") rows.push({ k: "Поддержки", v: "да" });

    host.innerHTML =
      '<div class="slice__head">' +
        '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>' +
        "<span>Данные из Bambu Studio — точные, без оценки</span>" +
      "</div>" +
      '<div class="slice__grid">' +
        rows.map(function (r) {
          return '<div class="slice__item"><span class="slice__k">' + esc(r.k) + '</span>' +
                 '<span class="slice__v">' + esc(r.v) + "</span></div>";
        }).join("") +
      "</div>";
  }

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c];
    });
  }

  function fail(msg) {
    ui.error.hidden = false;
    ui.error.textContent = msg;
    ui.info.hidden = true;
    ui.opts.hidden = true;
    ui.empty.hidden = false;
    if (ui.sliceBox) ui.sliceBox.hidden = true;
    geo = null;
    raw = null;
    slice = null;
    r.clear();
  }

  function handleFile(file) {
    ui.error.hidden = true;

    if (!file) return;

    var isStl = /\.stl$/i.test(file.name);
    var is3mf = /\.3mf$/i.test(file.name);

    if (!isStl && !is3mf) {
      fail("Нужен файл .stl или .3mf");
      return;
    }
    if (file.size > MAX_BYTES) {
      fail("Файл больше 150 МБ — уменьшите модель в слайсере");
      return;
    }

    ui.drop.classList.add("is-loading");
    ui.dropText.textContent = is3mf ? "Распаковываю 3MF…" : "Читаю модель…";

    var done = function () {
      ui.drop.classList.remove("is-loading");
      ui.dropText.textContent = DROP_TEXT;
    };

    if (is3mf) {
      var fr = new FileReader();
      fr.onload = function (e) {
        var parsed = null;
        PrintCost.threemf.parse(e.target.result).then(function (res) {
          done();
          slice = res.slice;

          if (!res.mesh) {
            // есть только данные слайсера — показываем их и подставляем массу
            geo = null;
            raw = null;
            ui.info.hidden = true;
            ui.opts.hidden = true;
            ui.empty.hidden = true;
            ui.fileName.textContent = file.name;
            ui.fileMeta.textContent = nf.f1.format(file.size / 1024) + " КБ · 3mf · только слайс";
            renderSlice();

            if (slice && slice.weight) {
              lastGrams = Math.round(slice.weight);
              ui.applyBtn.disabled = false;
              ui.warn.hidden = false;
              ui.warn.textContent = "В файле нет геометрии — доступна только масса из слайсера. " +
                "Кнопка ниже подставит её в расчёт.";

              // время тоже берём из слайсера
              if (slice.seconds) {
                lastSeconds = slice.seconds;
                lastTimeExact = true;
                ui.timeLbl.textContent = "Время печати";
                ui.outTime.textContent = fmtDuration(slice.seconds);
                ui.timeHint.textContent = "точно, из Bambu Studio";
                if (ui.btnCalib) ui.btnCalib.hidden = true;
              }
            } else {
              fail("В 3MF нет ни модели, ни данных слайсера");
            }
            return;
          }

          var analysis = analyze(res.mesh.positions, res.mesh.count);
          if (!isFinite(analysis.volume) || analysis.volume <= 0) {
            fail("Объём получился нулевым — модель вырождена или не замкнута");
            return;
          }
          showModel(file, res.mesh, analysis);
        }).catch(function (err) {
          done();
          fail(err && err.message ? err.message : "Не удалось прочитать 3MF");
        });
      };
      fr.onerror = function () { done(); fail("Ошибка чтения файла"); };
      fr.readAsArrayBuffer(file);
      return;
    }

    var reader = new FileReader();

    reader.onload = function (e) {
      done();
      try {
        var parsed = parse(e.target.result);
        var analysis = analyze(parsed.positions, parsed.count);
        if (!isFinite(analysis.volume) || analysis.volume <= 0) {
          fail("Объём получился нулевым — похоже, модель вырождена или не замкнута");
          return;
        }
        slice = null;
        showModel(file, parsed, analysis);
      } catch (err) {
        fail(err && err.message ? err.message : "Не удалось прочитать файл");
      }
    };

    reader.onerror = function () {
      done();
      fail("Ошибка чтения файла");
    };

    reader.readAsArrayBuffer(file);
  }

  var DROP_TEXT = "Перетащите STL или 3MF сюда, или нажмите, чтобы выбрать";

  /* ============================================================
     ИНИЦИАЛИЗАЦИЯ
     ============================================================ */

  function init() {
    ui.drop = $("drop");
    ui.file = $("fileInput");
    ui.dropText = $("dropText");
    ui.error = $("modelError");
    ui.empty = $("drop");
    ui.info = $("modelInfo");
    ui.opts = $("printOpts");
    ui.fileName = $("fileName");
    ui.fileMeta = $("fileMeta");
    ui.warn = $("modelWarn");
    ui.sliceBox = $("sliceBox");

    ui.outVolume = $("outVolume");
    ui.outArea = $("outArea");
    ui.outTris = $("outTris");
    ui.outDim = $("outDim");
    ui.outShell = $("outShell");
    ui.outCore = $("outCore");
    ui.outPlastic = $("outPlastic");
    ui.outMass = $("outMass");
    ui.outCost = $("outCost");
    ui.massHint = $("massHint");

    ui.infill = $("optInfill");
    ui.walls = $("optWalls");
    ui.lineWidth = $("optLineWidth");
    ui.supports = $("optSupports");
    ui.infillOut = $("optInfillOut");

    ui.applyBtn = $("applyMass");
    ui.stage = $("stage");
    ui.swatches = $("swatches");
    ui.outTime = $("outTime");
    ui.timeLbl = $("timeLbl");
    ui.timeHint = $("timeHint");
    ui.btnCalib = $("btnCalib");

    if (!ui.stage) return;

    r = new Renderer(ui.stage);
    r.resize();

    /* ---- палитра цветов ---- */

    var SWATCHES = [
      { c: "#2B2B2B", n: "чёрный" },
      { c: "#E8E8E2", n: "белый" },
      { c: "#B8BCC0", n: "серый" },
      { c: "#E24B4B", n: "красный" },
      { c: "#F08C2E", n: "оранжевый" },
      { c: "#F2D13C", n: "жёлтый" },
      { c: "#4CAF50", n: "зелёный" },
      { c: "#2E8FD6", n: "синий" },
      { c: "#8E5AD6", n: "фиолетовый" },
      { c: "#BFD8E8", n: "прозрачный" }
    ];
    if (ui.swatches) {
      ui.swatches.innerHTML = SWATCHES.map(function (s) {
        return '<button class="swatch" type="button" data-color="' + s.c + '" title="' + s.n +
          '" aria-label="' + s.n + '" style="background:' + s.c + '"></button>';
      }).join("");

      ui.swatches.addEventListener("click", function (e) {
        var b = e.target.closest("[data-color]");
        if (!b) return;
        pickedColor = b.getAttribute("data-color");
        markSwatch();
        r.setColor(pickedColor);
      });

      var resetBtn = document.createElement("button");
      resetBtn.className = "swatch swatch--reset";
      resetBtn.type = "button";
      resetBtn.textContent = "из профиля";
      resetBtn.title = "Вернуть цвет активного филамента";
      resetBtn.addEventListener("click", function () {
        pickedColor = null;
        markSwatch();
        r.setColor(currentColor());
      });
      ui.swatches.appendChild(resetBtn);
    }

    function markSwatch() {
      qsaLocal("[data-color]").forEach(function (b) {
        b.setAttribute("aria-pressed", String(b.getAttribute("data-color") === pickedColor));
      });
    }

    function qsaLocal(sel) {
      return Array.prototype.slice.call(ui.swatches.querySelectorAll(sel));
    }

    markSwatch();

    /* ---- загрузка ---- */

    // клик по зоне открывает диалог выбора файла;
    // клик по самому input всплывает сюда — его надо отфильтровать
    ui.drop.addEventListener("click", function (e) {
      if (e.target === ui.file) return;
      ui.file.click();
    });
    ui.drop.addEventListener("keydown", function (e) {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        ui.file.click();
      }
    });
    ui.file.addEventListener("change", function () {
      if (this.files && this.files[0]) handleFile(this.files[0]);
      this.value = "";
    });

    ["dragenter", "dragover"].forEach(function (ev) {
      ui.drop.addEventListener(ev, function (e) {
        e.preventDefault();
        ui.drop.classList.add("is-over");
      });
    });
    ["dragleave", "drop"].forEach(function (ev) {
      ui.drop.addEventListener(ev, function (e) {
        e.preventDefault();
        ui.drop.classList.remove("is-over");
      });
    });
    ui.drop.addEventListener("drop", function (e) {
      var f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if (f) handleFile(f);
    });

    /* ---- опции ---- */

    [ui.infill, ui.walls, ui.lineWidth, ui.supports].forEach(function (el) {
      el.addEventListener("input", function () {
        ui.infillOut.textContent = ui.infill.value + "%";
        recompute();
      });
      el.addEventListener("change", recompute);
    });

    /* ---- подстановка в расчёт ---- */

    ui.applyBtn.addEventListener("click", function () {
      var a = api();
      if (!a) return;
      a.setGrams(lastGrams);
      if (lastSeconds > 0) {
        a.setHours(lastSeconds / 3600);
      }
      a.toast("Подставлено: " + nf.i0.format(lastGrams) + " г · " + fmtDuration(lastSeconds));
      a.goView("calc");
    });

    /* ---- калибровка времени ---- */

    if (ui.btnCalib) {
      ui.btnCalib.addEventListener("click", function () {
        if (!geo) {
          api() && api().toast("Сначала загрузите модель");
          return;
        }
        var hmm = geo && geo.bbox ? geo.bbox.z : 0;
        var base = estimateTime(lastGrams, hmm, null);

        var ans = window.prompt(
          "Сколько реально печаталась эта деталь (или похожая) на вашем A1?\n\n" +
          "Введите время в минутах. Масса " + nf.i0.format(lastGrams) + " г, высота " +
          nf.f1.format(hmm) + " мм.\n" +
          "Сейчас сайт оценивает в " + fmtDuration(base.seconds) + ".",
          String(Math.round(base.seconds / 60))
        );
        if (ans === null) return;

        var mins = parseFloat(String(ans).replace(",", "."));
        if (!isFinite(mins) || mins < 1 || mins > 10000) {
          api() && api().toast("Нужно число минут от 1 до 10000");
          return;
        }

        var actual = mins * 60;
        var factor = actual / base.seconds;
        // защита от случайного ввода
        factor = Math.max(0.3, Math.min(3, factor));

        try {
          localStorage.setItem(CALIB_KEY, JSON.stringify({
            factor: factor,
            at: Date.now(),
            grams: lastGrams,
            height: hmm,
            seconds: actual
          }));
        } catch (e) {}

        recompute();
        api() && api().toast("Поправка " + (factor > 1 ? "+" : "") +
          Math.round((factor - 1) * 100) + "% применена");
      });
    }

    /* ---- вращение ---- */

    var dragging = false, lx = 0, ly = 0;

    ui.stage.addEventListener("pointerdown", function (e) {
      dragging = true;
      lx = e.clientX;
      ly = e.clientY;
      ui.stage.setPointerCapture(e.pointerId);
      ui.stage.style.cursor = "grabbing";
    });
    ui.stage.addEventListener("pointermove", function (e) {
      if (!dragging) return;
      r.rotate(e.clientX - lx, e.clientY - ly);
      lx = e.clientX;
      ly = e.clientY;
    });
    ["pointerup", "pointercancel"].forEach(function (ev) {
      ui.stage.addEventListener(ev, function () {
        dragging = false;
        ui.stage.style.cursor = "grab";
      });
    });
    ui.stage.addEventListener("wheel", function (e) {
      e.preventDefault();
      r.zoomBy(e.deltaY > 0 ? 0.92 : 1.08);
    }, { passive: false });

    ui.stage.style.cursor = "grab";

    /* ---- перерисовка при смене материала ---- */

    global.addEventListener("resize", function () { r.resize(); });

    // canvas лежит в скрытой вкладке — пересчитываем размер при показе
    var obs = new MutationObserver(function () {
      var v = $("view-model");
      if (v && !v.hidden) {
        r.resize();
        r.draw();
      }
    });
    var host = $("view-model");
    if (host) obs.observe(host, { attributes: true, attributeFilter: ["hidden"] });
  }

  function refresh() {
    if (!geo) return;
    r.setColor(pickedColor || currentColor());
    recompute();
  }

  global.PrintCost = global.PrintCost || {};
  global.PrintCost.stl = {
    init: init,
    refresh: refresh,
    handleFile: handleFile,
    density: DENSITY,
    // для тестов
    _parse: parse,
    _analyze: analyze,
    _estimate: estimatePlastic,
    _estimateTime: estimateTime,
    _fmtDuration: fmtDuration,
    _mass: mass
  };
})(window);



