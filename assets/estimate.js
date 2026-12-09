/* ============================================================
   estimate.js — генератор сметы A4 в SVG.
   Один макет → PDF (печать), PNG (canvas), SVG, HTML, CSV, JSON.
   Никаких зависимостей: ни шрифтов, ни библиотек.
   ============================================================ */
(function (global) {
  "use strict";

  /* ---------- форматирование ---------- */
  var nf2 = new Intl.NumberFormat("ru-RU", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  var nf1 = new Intl.NumberFormat("ru-RU", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  var nf0 = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 0 });

  function rub(v, dec) {
    if (!isFinite(v)) v = 0;
    if (dec === 0) return nf0.format(Math.round(v));
    if (dec === 1) return nf1.format(v);
    return nf2.format(v);
  }
  function num(v) {
    var n = parseFloat(String(v).replace(",", "."));
    return isFinite(n) ? n : 0;
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  /* «3,00» → «3», «3,50» → «3,5», «228,80» → «228,8» */
  function trim(v, dec) {
    var s = rub(v, dec == null ? 2 : dec);
    if (s.indexOf(",") === -1) return s;
    s = s.replace(/0+$/, "").replace(/,$/, "");
    return s;
  }

  /* ---------- палитра сметы ---------- */
  var C = {
    ink: "#0F172A",
    body: "#334155",
    mute: "#64748B",
    faint: "#94A3B8",
    line: "#E2E8F0",
    soft: "#F8FAFC",
    accent: "#059669",
    accentSoft: "#ECFDF5",
    accentLine: "#A7F3D0",
    fil: "#10B981",
    el: "#0EA5E9",
    dep: "#8B5CF6",
    lab: "#F59E0B",
    mach: "#94A3B8",
    def: "#F43F5E",
    prof: "#D946EF"
  };

  var W = 794, H = 1123, PAD = 48;
  var CW = W - PAD * 2;

  /* ---------- примитивы ---------- */
  function text(x, y, s, o) {
    o = o || {};
    var attrs = [
      'x="' + x + '"',
      'y="' + y + '"',
      'font-size="' + (o.size || 11) + '"',
      'fill="' + (o.fill || C.body) + '"'
    ];
    if (o.weight) attrs.push('font-weight="' + o.weight + '"');
    if (o.anchor) attrs.push('text-anchor="' + o.anchor + '"');
    if (o.ls) attrs.push('letter-spacing="' + o.ls + '"');
    if (o.mono) attrs.push('font-family="ui-monospace, Consolas, \'Courier New\', monospace"');
    if (o.opacity) attrs.push('opacity="' + o.opacity + '"');
    return "<text " + attrs.join(" ") + ">" + esc(s) + "</text>";
  }

  function rect(x, y, w, h, o) {
    o = o || {};
    var attrs = ['x="' + x + '"', 'y="' + y + '"', 'width="' + w + '"', 'height="' + h + '"'];
    if (o.r) attrs.push('rx="' + o.r + '"');
    attrs.push('fill="' + (o.fill || "none") + '"');
    if (o.stroke) attrs.push('stroke="' + o.stroke + '"');
    if (o.sw) attrs.push('stroke-width="' + o.sw + '"');
    return "<rect " + attrs.join(" ") + "/>";
  }

  function line(x1, y1, x2, y2, o) {
    o = o || {};
    return '<line x1="' + x1 + '" y1="' + y1 + '" x2="' + x2 + '" y2="' + y2 +
           '" stroke="' + (o.stroke || C.line) + '" stroke-width="' + (o.sw || 1) +
           '"' + (o.dash ? ' stroke-dasharray="' + o.dash + '"' : "") + "/>";
  }

  function label(s, y) {
    return text(PAD, y, s, { size: 9, weight: 700, fill: C.mute, ls: "1.6" });
  }

  /* ---------- сборка строк сметы ---------- */

  // variant: "self" | "friend" | "customer"
  function rows(d, variant) {
    var c = d.calc;
    var list = [];

    /* ---- заказчику: только то, что он оплачивает ---- */
    if (variant === "customer") {
      var subtotal = c.subtotal > 0 ? c.subtotal : 1;
      var directShare = (c.direct + c.mach) / subtotal;
      var laborShare = c.labor / subtotal;

      // строки дают цену ДО скидки; скидка вычитается отдельной строкой ниже
      var baseTotal = c.total;
      var printPrice = Math.round(baseTotal * directShare);
      var laborPrice = baseTotal - printPrice;

      list.push({
        name: "Изготовление детали",
        note: c.qty > 1 ? "печать " + c.qty + " шт" : "печать на 3D-принтере",
        qty: rub(c.hours, 1) + " ч · " + rub(c.massTotal, 0) + " г",
        sum: printPrice,
        color: C.fil
      });

      if (laborPrice > 0) {
        list.push({
          name: "Подготовка и обработка",
          note: "подготовка модели, съём, зачистка",
          qty: rub(d.prep, 1) + " ч",
          sum: laborPrice,
          color: C.lab
        });
      }

      return list;
    }

    /* ---- себе и другу: реальные статьи ---- */
    list.push({
      name: "Филамент",
      note: d.materialName || "материал",
      qty: rub(c.massTotal, 1) + " г",
      sum: c.fil,
      color: C.fil
    });

    list.push({
      name: "Электроэнергия",
      note: d.watts + " Вт × " + rub(d.elec, 2) + " ₽/кВт·ч",
      qty: rub(c.kwh / Math.max(1, d.elec), 2) + " кВт·ч",
      sum: c.kwh,
      color: C.el
    });

    list.push({
      name: "Износ принтера",
      note: rub(d.printer, 0) + " ₽ ÷ " + rub(d.life, 0) + " ч",
      qty: rub(c.hours, 1) + " ч",
      sum: c.dep,
      color: C.dep
    });

    if (c.labor > 0 && variant === "self") {
      list.push({
        name: "Работа",
        note: "подготовка, съём, обработка",
        qty: rub(d.prep, 1) + " ч",
        sum: c.labor,
        color: C.lab
      });
    }

    if (c.mach > 0) {
      list.push({
        name: "Машинное время",
        note: "занятость принтера",
        qty: rub(c.hours, 1) + " ч",
        sum: c.mach,
        color: C.mach
      });
    }

    return list;
  }

  /* итог и подписи зависят от адресата */
  function variantInfo(d) {
    var c = d.calc;
    var v = d.variant || "customer";
    var friendPrice = c.friend != null ? c.friend : c.direct * (1 + (d.defect || 0) / 100) * 1.3;
    var selfPrice = c.self != null ? c.self : c.direct;

    if (v === "self") {
      return {
        key: "self",
        badge: "ВНУТРЕННИЙ РАСЧЁТ",
        total: selfPrice,
        totalBefore: null,
        totalLabel: "СЕБЕСТОИМОСТЬ ПЕЧАТИ",
        note: "Документ для себя: видно полную структуру затрат и все варианты цены."
      };
    }
    if (v === "friend") {
      return {
        key: "friend",
        badge: "РАСЧЁТ ДЛЯ ДРУГА",
        total: friendPrice,
        totalBefore: null,
        totalLabel: "ЦЕНА ПО-ДРУЖЕСКИ",
        note: "Считано без оплаты моего времени — только материал, печать и небольшой запас."
      };
    }
    return {
      key: "customer",
      badge: "КОММЕРЧЕСКОЕ ПРЕДЛОЖЕНИЕ",
      total: c.totalAfter != null ? c.totalAfter : c.total,
      totalBefore: c.hasDiscount ? c.total : null,
      totalLabel: "ИТОГО К ОПЛАТЕ",
      note: ""
    };
  }

  /* ---------- главный рендер ---------- */
  function build(d) {
    var c = d.calc;
    var V = variantInfo(d);
    var isSelf = V.key === "self";
    var isCustomer = V.key === "customer";
    var out = [];
    var Y = 0;

    /* рамка листа */
    out.push(rect(0, 0, W, H, { fill: "#FFFFFF" }));
    out.push(rect(0, 0, W, 6, { fill: C.accent }));

    /* ---- шапка ---- */
    // заказчику не показываем бренд инструмента, если мастерская не задана
    if (d.shopName) {
      out.push(text(PAD, 66, d.shopName, { size: 19, weight: 700, fill: C.ink }));
      if (d.shopTagline) {
        out.push(text(PAD, 85, d.shopTagline, { size: 9.5, fill: C.mute }));
      }
    }

    out.push(text(W - PAD, 56, V.badge, { size: 8.5, weight: 700, fill: C.faint, anchor: "end", ls: "1.6" }));
    out.push(text(W - PAD, 76, "№ " + (d.number || "—"), { size: 13, weight: 600, fill: C.ink, anchor: "end" }));
    out.push(text(W - PAD, 92, d.date || "", { size: 9.5, fill: C.mute, anchor: "end" }));

    out.push(line(PAD, 110, W - PAD, 110));
    Y = 110;

    /* ---- заголовок изделия ---- */
    Y += 40;
    out.push(text(PAD, Y, d.title || "Деталь без названия", { size: 24, weight: 700, fill: C.ink }));

    Y += 20;
    var swatch = d.materialColor || C.fil;
    out.push(rect(PAD, Y - 8, 9, 9, { r: 2, fill: swatch, stroke: "rgba(0,0,0,.12)", sw: 0.5 }));
    // заказчику — только тип материала, без закупочной цены за килограмм
    out.push(text(PAD + 16, Y, isCustomer ? (d.materialName || "материал") : (d.materialLine || "материал не выбран"), {
      size: 10.5, fill: C.mute
    }));

    if (d.customer && !isSelf) {
      out.push(text(W - PAD, Y, "Заказчик: " + d.customer, { size: 10, fill: C.mute, anchor: "end" }));
    }

    Y += 16;
    out.push(line(PAD, Y, W - PAD, Y));
    Y += 26;

    /* ---- параметры печати ---- */
    out.push(label("ПАРАМЕТРЫ ПЕЧАТИ", Y));
    Y += 14;

    var boxW = (CW - 24) / 3;
    var boxH = 58;
    var boxes = [
      { v: trim(c.hours, 2), u: "ч", l: "время печати" },
      { v: trim(c.massTotal, 1), u: "г", l: "масса филамента" },
      { v: String(c.qty), u: c.qty === 1 ? "деталь" : "деталей", l: "на печати" }
    ];

    boxes.forEach(function (b, i) {
      var x = PAD + i * (boxW + 12);
      out.push(rect(x, Y, boxW, boxH, { r: 10, fill: C.soft, stroke: C.line }));
      out.push(text(x + 14, Y + 31, b.v, { size: 19, weight: 600, fill: C.ink }));
      var tw = String(b.v).length * 10.6;
      out.push(text(x + 14 + tw + 6, Y + 31, b.u, { size: 10.5, fill: C.mute }));
      out.push(text(x + 14, Y + 47, b.l, { size: 9, fill: C.faint }));
    });

    Y += boxH + 34;

    /* ---- таблица ---- */
    out.push(label(isCustomer ? "СТОИМОСТЬ РАБОТ" : "СОСТАВ СТОИМОСТИ", Y));
    Y += 12;

    var colQty = PAD + CW * 0.56;
    var colSum = W - PAD;

    out.push(text(PAD, Y + 8, "СТАТЬЯ", { size: 8, weight: 600, fill: C.faint, ls: "1" }));
    out.push(text(colQty, Y + 8, "ОБЪЁМ", { size: 8, weight: 600, fill: C.faint, anchor: "end", ls: "1" }));
    out.push(text(colSum, Y + 8, "СУММА", { size: 8, weight: 600, fill: C.faint, anchor: "end", ls: "1" }));
    Y += 16;
    out.push(line(PAD, Y, W - PAD, Y));

    var items = rows(d, V.key);
    var rowH = 27;

    items.forEach(function (it) {
      Y += rowH;
      out.push(rect(PAD, Y - 14, 3, 12, { r: 1.5, fill: it.color }));
      out.push(text(PAD + 12, Y - 4, it.name, { size: 11.5, weight: 600, fill: C.ink }));
      out.push(text(PAD + 12, Y + 10, it.note, { size: 9, fill: C.faint }));
      out.push(text(colQty, Y - 4, it.qty, { size: 10.5, fill: C.body, anchor: "end" }));
      out.push(text(colSum, Y - 4, rub(it.sum) + " ₽", { size: 11.5, weight: 600, fill: C.ink, anchor: "end" }));
    });

    Y += 12;
    out.push(line(PAD, Y, W - PAD, Y));

    /* ---- надбавки ---- */
    function addRow(name, note, value, o) {
      o = o || {};
      Y += 22;
      out.push(text(PAD, Y, name, { size: 11, weight: o.bold ? 700 : 500, fill: o.bold ? C.ink : C.body }));
      out.push(text(colSum, Y, (o.plus ? "+ " : "") + rub(value) + " ₽", {
        size: o.bold ? 13 : 11.5,
        weight: o.bold ? 700 : 600,
        fill: o.bold ? C.ink : C.body,
        anchor: "end"
      }));
      if (note) {
        Y += 13;
        out.push(text(PAD, Y, note, { size: 9, fill: C.faint }));
      }
      Y += 6;
    }

    if (isSelf) {
      // внутренний расчёт: видно всё, включая маржу
      addRow("Себестоимость",
        "материал · энергия · износ" + (c.labor > 0 ? " · работа" : ""),
        c.subtotal, { bold: true });

      if (c.defect > 0) {
        addRow("Резерв на брак", rub(d.defect, 1) + "% — возможные неудачные печати", c.defect, { plus: true });
      }
      if (c.profit > 0) {
        addRow("Наценка", rub(d.profit, 1) + "% — прибыль с заказа", c.profit, { plus: true });
      }
    } else if (V.key === "friend") {
      // другу: только материал и запас, без разговоров о наценке
      var friendExtra = V.total - c.direct;
      if (friendExtra > 0.5) {
        addRow("Запас на брак и расходники",
          "неудачные печати, сопло, стол", friendExtra, { plus: true });
      }
    }

    // скидка — видна только там, где она применяется (заказчику)
    if (V.totalBefore != null && V.totalBefore > V.total + 0.005) {
      Y += 22;
      out.push(text(PAD, Y, "Скидка", { size: 11, weight: 500, fill: C.body }));
      out.push(text(colSum, Y, "− " + rub(V.totalBefore - V.total) + " ₽", {
        size: 11.5, weight: 600, fill: C.accent, anchor: "end"
      }));
      Y += 13;
      out.push(text(PAD, Y, rub(c.discountPct, 1) + "% от стоимости работ, без учёта материалов", { size: 9, fill: C.faint }));
      Y += 6;
    }

    Y += 16;

    /* ---- итог ---- */
    var hasDisc = V.totalBefore != null && V.totalBefore > V.total + 0.005;
    var totalH = 84;

    out.push(rect(PAD, Y, CW, totalH, { r: 14, fill: C.accentSoft, stroke: C.accentLine, sw: 1.5 }));
    out.push(text(PAD + 22, Y + 29, V.totalLabel, { size: 9, weight: 700, fill: C.accent, ls: "1.6" }));

    var totalSub = c.qty > 1
      ? c.qty + " деталей · " + rub(V.total / c.qty) + " ₽ за штуку"
      : hasDisc
        ? "за одну деталь · скидка " + rub(c.discountPct, 1) + "%"
        : "за одну деталь";
    out.push(text(PAD + 22, Y + 55, totalSub, { size: 10, fill: "#047857" }));

    var totalStr = rub(V.total);
    var totalY = Y + 58;
    var totalW = totalStr.length * 18.6;
    var totalLeft = W - PAD - 34 - totalW;

    // «было» — слева от итога, в ту же строку
    if (hasDisc) {
      var oldStr = rub(V.totalBefore) + " ₽";
      var oldW = oldStr.length * 7.6;
      var oldX = totalLeft - 16;
      out.push(text(oldX, totalY - 4, oldStr, { size: 13, fill: C.faint, anchor: "end" }));
      out.push('<line x1="' + (oldX - oldW) + '" y1="' + (totalY - 8) + '" x2="' + (oldX + 2) +
        '" y2="' + (totalY - 8) + '" stroke="' + C.def + '" stroke-width="1.5"/>');
    }

    out.push(text(W - PAD - 34, totalY, totalStr, { size: 34, weight: 700, fill: C.accent, anchor: "end" }));
    out.push(text(W - PAD - 22, totalY, "₽", { size: 20, weight: 600, fill: C.accent, anchor: "end", opacity: 0.75 }));

    Y += totalH + 30;

    /* ---- полоса состава и варианты цены — только для себя ---- */
    if (isSelf) {
      out.push(label("ИЗ ЧЕГО СЛОЖИЛАСЬ ЦЕНА", Y));
      Y += 14;

      var segs = [
        { k: "fil", v: c.fil, c: C.fil },
        { k: "kwh", v: c.kwh, c: C.el },
        { k: "dep", v: c.dep, c: C.dep },
        { k: "labor", v: c.labor, c: C.lab },
        { k: "mach", v: c.mach, c: C.mach },
        { k: "defect", v: c.defect, c: C.def },
        { k: "profit", v: c.profit, c: C.prof }
      ];
      var total = c.total > 0 ? c.total : 1;
      var barW = CW, barH = 12, acc = 0;

      out.push(rect(PAD, Y, barW, barH, { r: 6, fill: "#F1F5F9" }));

      var visible = segs.filter(function (s) { return s.v > 0.0001; });
      visible.forEach(function (s, i) {
        var w = s.v / total * barW;
        out.push(
          '<rect x="' + (PAD + acc) + '" y="' + Y + '" width="' + w.toFixed(2) + '" height="' + barH +
          '" fill="' + s.c + '"' + (i === 0 ? ' rx="6"' : "") + "/>"
        );
        acc += w;
      });
      out.push('<rect x="' + (PAD + barW - 6) + '" y="' + Y + '" width="6" height="' + barH + '" rx="6" fill="' +
        (visible.length ? visible[visible.length - 1].c : "#F1F5F9") + '"/>');

      Y += barH + 16;

      var legendItems = [
        { n: "Филамент", v: c.fil, c: C.fil },
        { n: "Электричество", v: c.kwh, c: C.el },
        { n: "Износ", v: c.dep, c: C.dep },
        { n: "Работа", v: c.labor, c: C.lab },
        { n: "Брак", v: c.defect, c: C.def },
        { n: "Наценка", v: c.profit, c: C.prof }
      ].filter(function (i) { return i.v > 0.0001; });

      var colW = CW / 2;
      var legendRowH = 17;
      legendItems.forEach(function (it, i) {
        var col = i % 2, row = Math.floor(i / 2);
        var x = PAD + col * colW;
        var y = Y + row * legendRowH;
        out.push(rect(x, y - 7, 8, 8, { r: 2, fill: it.c }));
        out.push(text(x + 14, y, it.n, { size: 9.5, fill: C.body }));
        out.push(text(x + colW - 56, y, rub(it.v / total * 100, 1) + "%", { size: 9, fill: C.faint, anchor: "end" }));
        out.push(text(x + colW - 8, y, rub(it.v) + " ₽", { size: 9.5, weight: 600, fill: C.ink, anchor: "end" }));
      });

      Y += Math.ceil(legendItems.length / 2) * legendRowH + 26;

      /* три цены — внутренняя информация */
      out.push(label("ВАРИАНТЫ ЦЕНЫ", Y));
      Y += 14;

      var variants = [
        { n: "Для себя", v: c.self, d: "без оплаты труда" },
        { n: "Друзьям", v: c.friend, d: "труд в подарок, +30%" },
        { n: "Заказчику", v: c.total, d: "с работой и наценкой", main: true }
      ];
      var vW = (CW - 24) / 3;

      variants.forEach(function (v, i) {
        var x = PAD + i * (vW + 12);
        out.push(rect(x, Y, vW, 66, {
          r: 10,
          fill: v.main ? C.accentSoft : "#FFFFFF",
          stroke: v.main ? C.accentLine : C.line,
          sw: v.main ? 1.5 : 1
        }));
        var col = v.main ? C.accent : C.ink;
        out.push(text(x + 14, Y + 22, v.n, { size: 10, weight: 600, fill: v.main ? C.accent : C.mute }));
        out.push(text(x + 14, Y + 45, rub(v.v, 2), { size: 16, weight: 700, fill: col }));
        var vw = String(rub(v.v, 2)).length * 8.6;
        out.push(text(x + 14 + vw + 4, Y + 45, "₽", { size: 10, fill: col, opacity: v.main ? 0.85 : 0.6 }));
        out.push(text(x + 14, Y + 58, v.d, { size: 8.5, fill: C.faint }));
      });

      Y += 66 + 26;
    }

    /* ---- примечания ---- */
    var notes = d.notes;
    if (V.note) {
      notes = notes ? notes + " " + V.note : V.note;
    }

    if (notes) {
      out.push(label("ПРИМЕЧАНИЕ", Y));
      Y += 16;
      wrapText(notes, CW, { size: 9.5, fill: C.body, lineH: 14 }).forEach(function (ln) {
        out.push(text(PAD, Y, ln, { size: 9.5, fill: C.body }));
        Y += 14;
      });
    }

    /* ---- подвал ---- */
    var footY = H - 76;
    out.push(line(PAD, footY, W - PAD, footY));

    var footLines = [];
    if (d.validUntil) footLines.push("Смета действительна до " + d.validUntil);
    if (d.contact) footLines.push(d.contact);
    if (!isCustomer) footLines.push("Рассчитано в PrintCost · Bambu Lab A1");

    out.push(text(PAD, footY + 20, footLines[0] || "", { size: 9, fill: C.mute }));
    out.push(text(PAD, footY + 36, footLines[1] || "", { size: 9, fill: C.mute }));
    if (footLines[2]) out.push(text(W - PAD, footY + 20, footLines[2], { size: 8.5, fill: C.faint, anchor: "end" }));

    /* ---- сборка ---- */
    return '<svg xmlns="http://www.w3.org/2000/svg" width="' + W + '" height="' + H +
      '" viewBox="0 0 ' + W + " " + H + '" font-family="\'Segoe UI\', -apple-system, Roboto, Arial, sans-serif">' +
      out.join("") + "</svg>";
  }

  /* ---------- перенос текста по ширине ---------- */
  function wrapText(str, maxWidth, o) {
    var font = o.size || 10;
    var perChar = font * 0.52;
    var maxChars = Math.max(20, Math.floor(maxWidth / perChar));
    var words = String(str).split(/\s+/);
    var lines = [], cur = "";
    words.forEach(function (w) {
      if (!cur.length) { cur = w; return; }
      if ((cur + " " + w).length <= maxChars) cur += " " + w;
      else { lines.push(cur); cur = w; }
    });
    if (cur) lines.push(cur);
    return lines;
  }

  /* ---------- экспорт ---------- */

  function download(filename, content, mime) {
    var blob = content instanceof Blob ? content : new Blob([content], { type: mime || "text/plain;charset=utf-8" });
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
  }

  function exportSVG(svg, name) {
    download(name + ".svg", svg, "image/svg+xml;charset=utf-8");
  }

  function exportPNG(svg, name, scale) {
    scale = scale || 216 / 72; // ≈3x
    return new Promise(function (resolve, reject) {
      var img = new Image();
      var blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" });
      var url = URL.createObjectURL(blob);

      img.onload = function () {
        var canvas = document.createElement("canvas");
        canvas.width = W * scale;
        canvas.height = H * scale;
        var ctx = canvas.getContext("2d");
        ctx.fillStyle = "#FFFFFF";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        canvas.toBlob(function (b) {
          URL.revokeObjectURL(url);
          download(name + ".png", b, "image/png");
          resolve();
        }, "image/png");
      };
      img.onerror = function (e) {
        URL.revokeObjectURL(url);
        reject(e);
      };
      img.src = url;
    });
  }

  function exportHTML(svg, name, title) {
    var doc = '<!DOCTYPE html><html lang="ru"><head><meta charset="utf-8">' +
      '<meta name="viewport" content="width=device-width, initial-scale=1">' +
      "<title>" + esc(title || "Смета") + "</title><style>" +
      "html,body{margin:0;padding:0;background:#EEF2F7}" +
      "body{display:flex;justify-content:center;padding:24px 12px;font-family:'Segoe UI',Arial,sans-serif}" +
      ".sheet{background:#fff;box-shadow:0 8px 32px rgba(15,23,42,.16);border-radius:8px;overflow:hidden;max-width:100%}" +
      ".sheet svg{display:block;width:100%;height:auto;max-width:794px}" +
      "@media print{body{background:#fff;padding:0}.sheet{box-shadow:none;border-radius:0}}" +
      "@page{size:A4;margin:0}" +
      "</style></head><body><div class=\"sheet\">" + svg + "</div></body></html>";
    download(name + ".html", doc, "text/html;charset=utf-8");
  }

  function csvEscape(v) {
    var s = String(v == null ? "" : v);
    return /[;"\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  function exportCSV(d, name) {
    var c = d.calc;
    var V = variantInfo(d);
    var isSelf = V.key === "self";
    var isCustomer = V.key === "customer";
    var L = [];

    L.push([isCustomer ? "Коммерческое предложение" : "Смета", d.number, d.date].map(csvEscape).join(";"));
    L.push(["Изделие", d.title].map(csvEscape).join(";"));
    L.push(["Материал", d.materialLine].map(csvEscape).join(";"));
    if (d.customer && !isSelf) L.push(["Заказчик", d.customer].map(csvEscape).join(";"));
    L.push("");
    L.push(["Статья", "Объём", "Сумма, руб"].map(csvEscape).join(";"));

    rows(d, V.key).forEach(function (it) {
      L.push([it.name, it.qty, it.sum.toFixed(2).replace(".", ",")].map(csvEscape).join(";"));
    });

    L.push("");

    if (isSelf) {
      L.push(["Себестоимость", "", c.subtotal.toFixed(2).replace(".", ",")].map(csvEscape).join(";"));
      if (c.defect) L.push(["Резерв на брак", d.defect + "%", c.defect.toFixed(2).replace(".", ",")].map(csvEscape).join(";"));
      if (c.profit) L.push(["Наценка", d.profit + "%", c.profit.toFixed(2).replace(".", ",")].map(csvEscape).join(";"));
    }
    if (V.key === "friend") {
      var extra = V.total - c.direct;
      if (extra > 0.5) L.push(["Запас на брак и расходники", "", extra.toFixed(2).replace(".", ",")].map(csvEscape).join(";"));
    }

    if (V.totalBefore != null && V.totalBefore > V.total + 0.005) {
      L.push(["Скидка", c.discountPct + "%", "−" + (V.totalBefore - V.total).toFixed(2).replace(".", ",")].map(csvEscape).join(";"));
      L.push(["Было", "", V.totalBefore.toFixed(2).replace(".", ",")].map(csvEscape).join(";"));
    }

    L.push([V.totalLabel, "", V.total.toFixed(2).replace(".", ",")].map(csvEscape).join(";"));

    // внутренние варианты цены — только в документе для себя
    if (isSelf) {
      L.push("");
      L.push(["Для себя", "", c.self.toFixed(2).replace(".", ",")].map(csvEscape).join(";"));
      L.push(["Друзьям", "", c.friend.toFixed(2).replace(".", ",")].map(csvEscape).join(";"));
      L.push(["Заказчику", "", c.total.toFixed(2).replace(".", ",")].map(csvEscape).join(";"));
    }

    // BOM, чтобы Excel не ломал кириллицу
    download(name + ".csv", "\uFEFF" + L.join("\r\n"), "text/csv;charset=utf-8");
  }

  /* ---------- PDF через печать ---------- */
  var printPending = false;

  function printSheet(svg) {
    // ВАЖНО: используем существующий #printRoot из index.html, иначе элемент
    // не попадает под правило @media print и документ печатается пустым.
    var host = document.getElementById("printRoot") || document.querySelector(".print-root");
    if (!host) {
      host = document.createElement("div");
      host.className = "print-root";
      document.body.appendChild(host);
    }
    host.innerHTML = svg;

    if (printPending) return;
    printPending = true;

    // ждём пересчёта раскладки, но не полагаемся только на rAF:
    // в фоновых вкладках кадры не рисуются и печать бы не открылась
    var fired = false;
    function go() {
      if (fired) return;
      fired = true;
      printPending = false;
      window.print();
    }

    requestAnimationFrame(function () {
      requestAnimationFrame(go);
    });
    setTimeout(go, 120);
  }

  global.PrintCost = global.PrintCost || {};
  global.PrintCost.estimate = {
    build: build,
    exportSVG: exportSVG,
    exportPNG: exportPNG,
    exportHTML: exportHTML,
    exportCSV: exportCSV,
    printSheet: printSheet,
    download: download,
    rub: rub
  };
})(window);
