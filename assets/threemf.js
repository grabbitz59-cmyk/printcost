/* ============================================================
   threemf.js — разбор .3mf (ZIP + XML) в браузере.
   Достаёт готовые вес и время из Bambu Studio, если файл слайсили.
   Если нет — считает объём по геометрии.
   ============================================================ */
(function (global) {
  "use strict";

  /* ---------- минимальный ZIP-ридер ---------- */

  function findEOCD(view, len) {
    // сигнатура конца центрального каталога: 0x06054b50
    var maxBack = Math.min(len, 66000);
    for (var i = len - 22; i >= len - maxBack && i >= 0; i--) {
      if (view.getUint32(i, true) === 0x06054b50) return i;
    }
    return -1;
  }

  async function inflateRaw(bytes) {
    if (typeof DecompressionStream === "undefined") {
      throw new Error("Браузер не умеет распаковывать ZIP (нет DecompressionStream)");
    }
    var ds = new DecompressionStream("deflate-raw");
    var stream = new Blob([bytes]).stream().pipeThrough(ds);
    var buf = await new Response(stream).arrayBuffer();
    return new Uint8Array(buf);
  }

  async function unzip(buffer) {
    var view = new DataView(buffer);
    var bytes = new Uint8Array(buffer);
    var eocd = findEOCD(view, buffer.byteLength);
    if (eocd < 0) throw new Error("Это не ZIP-архив (нет центрального каталога)");

    var count = view.getUint16(eocd + 10, true);
    var cdOffset = view.getUint32(eocd + 16, true);
    if (cdOffset >= buffer.byteLength) throw new Error("Повреждён центральный каталог");

    var files = {};
    var p = cdOffset;

    for (var i = 0; i < count; i++) {
      if (p + 46 > buffer.byteLength || view.getUint32(p, true) !== 0x02014b50) break;

      var method = view.getUint16(p + 10, true);
      var compSize = view.getUint32(p + 20, true);
      var nameLen = view.getUint16(p + 28, true);
      var extraLen = view.getUint16(p + 30, true);
      var commentLen = view.getUint16(p + 32, true);
      var localOff = view.getUint32(p + 42, true);

      var name = new TextDecoder("utf-8").decode(bytes.subarray(p + 46, p + 46 + nameLen));

      // локальный заголовок: у него свои длины имени и extra
      var lNameLen = view.getUint16(localOff + 26, true);
      var lExtraLen = view.getUint16(localOff + 28, true);
      var dataStart = localOff + 30 + lNameLen + lExtraLen;

      if (dataStart + compSize <= buffer.byteLength && compSize > 0) {
        var chunk = bytes.subarray(dataStart, dataStart + compSize);
        try {
          var raw = method === 0 ? chunk : await inflateRaw(chunk);
          files[name] = new TextDecoder("utf-8").decode(raw);
        } catch (e) {
          // отдельный файл не распаковался — не рушим весь архив
          files[name] = null;
        }
      }

      p += 46 + nameLen + extraLen + commentLen;
    }

    return files;
  }

  /* ---------- разбор XML без DOMParser-зависимостей ---------- */

  function attr(tag, name) {
    var re = new RegExp(name + '\\s*=\\s*"([^"]*)"');
    var m = re.exec(tag);
    if (m) return m[1];
    var re2 = new RegExp(name + "\\s*=\\s*'([^']*)'");
    var m2 = re2.exec(tag);
    return m2 ? m2[1] : null;
  }

  function num(v) {
    var n = parseFloat(v);
    return isFinite(n) ? n : 0;
  }

  /* ---------- метаданные слайса ---------- */

  function parseSliceInfo(xml) {
    var out = { weight: null, seconds: null, printer: null, nozzle: null, layer: null, supports: null, plates: 0 };

    // ищем все <metadata key="..." value="..."/>
    var re = /<metadata\b[^>]*>/g, m;
    while ((m = re.exec(xml)) !== null) {
      var tag = m[0];
      var key = attr(tag, "key");
      var val = attr(tag, "value");
      if (!key || val == null) continue;

      var k = key.toLowerCase();
      var v = val.trim();

      if (k === "weight" || k === "filament weight" || k === "total weight") {
        var w = num(v);
        if (w > 0 && (out.weight == null || w > out.weight)) out.weight = w;
      } else if (k === "prediction" || k === "total time" || k === "time") {
        var t = num(v);
        if (t > 0 && (out.seconds == null || t > out.seconds)) out.seconds = t;
      } else if (k === "printer_model_id" || k === "printer") {
        if (!out.printer) out.printer = v;
      } else if (k === "nozzle_diameter" || k === "nozzle_diameters") {
        if (!out.nozzle) out.nozzle = v;
      } else if (k === "layer_height") {
        if (!out.layer) out.layer = v;
      } else if (k === "support_used") {
        out.supports = v;
      }
    }

    // число тарелок (плит) в проекте
    out.plates = (xml.match(/<plate\b/g) || []).length;
    if (out.plates === 0) out.plates = 1;

    return out;
  }

  /* ---------- геометрия из 3D/3dmodel.model ---------- */

  function parseMesh(xml) {
    var verts = [];
    var vre = /<vertex\b([^>]*)\/?>/g, m;
    while ((m = vre.exec(xml)) !== null) {
      var t = m[1];
      verts.push(num(attr(t, "x")), num(attr(t, "y")), num(attr(t, "z")));
    }

    var idx = [];
    var tre = /<triangle\b([^>]*)\/?>/g;
    while ((m = tre.exec(xml)) !== null) {
      var g = m[1];
      idx.push(num(attr(g, "v1")), num(attr(g, "v2")), num(attr(g, "v3")));
    }

    if (!idx.length || !verts.length) return null;

    var count = idx.length / 3;
    var pos = new Float32Array(count * 9);
    for (var i = 0; i < count; i++) {
      for (var k = 0; k < 3; k++) {
        var vi = idx[i * 3 + k];
        pos[i * 9 + k * 3] = verts[vi * 3] || 0;
        pos[i * 9 + k * 3 + 1] = verts[vi * 3 + 1] || 0;
        pos[i * 9 + k * 3 + 2] = verts[vi * 3 + 2] || 0;
      }
    }

    return { positions: pos, count: count, format: "3mf" };
  }

  /* ---------- главный вход ---------- */

  async function parse(buffer) {
    if (buffer.byteLength < 100) throw new Error("Файл слишком мал для 3MF");

    var files = await unzip(buffer);
    var names = Object.keys(files).filter(function (n) { return files[n]; });
    if (!names.length) throw new Error("В архиве нет читаемых файлов");

    var result = {
      format: "3mf",
      slice: null,
      mesh: null,
      files: names.length
    };

    // 1) готовые данные слайсера
    var sliceNames = names.filter(function (n) { return /slice_info\.config$/i.test(n); });
    if (sliceNames.length) {
      var xml = files[sliceNames[0]];
      if (xml) {
        var s = parseSliceInfo(xml);
        if (s.weight || s.seconds) result.slice = s;
      }
    }

    // 2) геометрия модели
    var modelNames = names.filter(function (n) { return /3dmodel\.model$/i.test(n); });
    for (var i = 0; i < modelNames.length && !result.mesh; i++) {
      var mesh = parseMesh(files[modelNames[i]]);
      if (mesh && mesh.count > 0) result.mesh = mesh;
    }

    if (!result.slice && !result.mesh) {
      throw new Error("В 3MF нет ни данных слайсера, ни модели");
    }

    return result;
  }

  global.PrintCost = global.PrintCost || {};
  global.PrintCost.threemf = {
    parse: parse,
    _unzip: unzip,
    _sliceInfo: parseSliceInfo,
    _mesh: parseMesh
  };
})(window);
