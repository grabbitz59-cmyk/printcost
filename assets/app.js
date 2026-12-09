/* ============================================================
   app.js — состояние, расчёт, профили филамента, катушки, экспорт
   ============================================================ */
(function () {
  "use strict";

  /* ================= модели по умолчанию ================= */

  // цены ориентировочные на конец 2026, пользователь правит под себя
  var DEFAULT_MATERIALS = [
    { id: "m1", name: "PLA «Galaxy Black»", type: "PLA", price: 850, spool: 1000, left: 780, color: "#2B2B2B", colorName: "чёрный" },
    { id: "m2", name: "PLA белый матовый", type: "PLA", price: 820, spool: 1000, left: 1000, color: "#E8E8E2", colorName: "белый" },
    { id: "m3", name: "PETG прозрачный", type: "PETG", price: 1050, spool: 1000, left: 640, color: "#BFD8E8", colorName: "прозрачный" },
    { id: "m4", name: "ABS серый", type: "ABS", price: 1200, spool: 1000, left: 320, color: "#8A8D91", colorName: "серый" },
    { id: "m5", name: "TPU чёрный", type: "TPU", price: 1800, spool: 500, left: 500, color: "#1C1C1C", colorName: "чёрный" }
  ];

  var DEFAULTS = {
    hours: 3,
    grams: 220,
    qty: 1,
    purge: 4,
    elec: 5,
    watts: 87,
    printer: 30000,
    life: 5000,
    rate: 500,
    prep: 0.5,
    mach: 0,
    defect: 5,
    profit: 30,
    discount: 0,
    activeMaterial: "m1"
  };

  var DEFAULT_DOC = {
    title: "",
    customer: "",
    shop: "",
    contact: "",
    number: "",
    valid: "",
    notes: "",
    audience: "customer"
  };

  var AUDIENCE = {
    self: {
      hint: "внутренний расчёт — видны все затраты и наценка",
      badge: "ВНУТРЕННИЙ РАСЧЁТ"
    },
    friend: {
      hint: "для друга — по себестоимости, без оплаты вашего труда",
      badge: "РАСЧЁТ ДЛЯ ДРУГА"
    },
    customer: {
      hint: "для заказчика — только его цена и состав работ",
      badge: "КОММЕРЧЕСКОЕ ПРЕДЛОЖЕНИЕ"
    }
  };

  var SEGMENTS = [
    { key: "fil", name: "Филамент", color: "var(--c-fil)" },
    { key: "kwh", name: "Электричество", color: "var(--c-el)" },
    { key: "dep", name: "Износ", color: "var(--c-dep)" },
    { key: "labor", name: "Ваш труд", color: "var(--c-lab)" },
    { key: "mach", name: "Машинное время", color: "var(--c-mach)" },
    { key: "defect", name: "Резерв на брак", color: "var(--c-def)" },
    { key: "profit", name: "Наценка", color: "var(--c-prof)" }
  ];

  var KEY_STATE = "printcost.state.v3";
  var KEY_MATS = "printcost.materials.v3";
  var KEY_DOC = "printcost.doc.v3";
  var KEY_HIST = "printcost.history.v1";
  var HIST_LIMIT = 120;

  /* ================= состояние ================= */

  var state = Object.assign({}, DEFAULTS);
  var materials = [];
  var doc = Object.assign({}, DEFAULT_DOC);
  var history = [];
  var view = "calc";

  /* ================= утилиты ================= */

  function $(id) { return document.getElementById(id); }
  function qsa(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  var nf0 = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 0 });
  var nf1 = new Intl.NumberFormat("ru-RU", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  var nf2 = new Intl.NumberFormat("ru-RU", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  function rub(v) { return (isFinite(v) ? nf0 : nf0).format(Math.round(v || 0)) + " ₽"; }
  function rub2(v) { return nf2.format(v || 0) + " ₽"; }
  function num(v) {
    var n = parseFloat(String(v).replace(",", "."));
    return isFinite(n) ? n : 0;
  }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function today() {
    var d = new Date();
    return String(d.getDate()).padStart(2, "0") + "." + String(d.getMonth() + 1).padStart(2, "0") + "." + d.getFullYear();
  }

  /* «2026-12-15» (значение input[type=date]) → «15.12.2026» */
  function ruDate(iso) {
    if (!iso) return "";
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso).trim());
    if (m) return m[3] + "." + m[2] + "." + m[1];
    return String(iso); // уже в человеческом виде или пусто
  }
  function uid() {
    return "m" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }

  /* ================= материалы ================= */

  function activeMaterial() {
    for (var i = 0; i < materials.length; i++) {
      if (materials[i].id === state.activeMaterial) return materials[i];
    }
    return materials[0] || null;
  }

  function activePrice() {
    var m = activeMaterial();
    return m ? m.price : 850;
  }

  /* ================= расчёт ================= */

  function compute() {
    var s = state;
    var hours = Math.max(0, s.hours);
    var qty = Math.max(1, Math.floor(s.qty || 1));
    var massTotal = Math.max(0, s.grams) * qty * (1 + Math.max(0, s.purge) / 100);

    var fil = massTotal / 1000 * Math.max(0, activePrice());
    var kwh = hours * Math.max(0, s.watts) / 1000 * Math.max(0, s.elec);
    var dep = s.life > 0 ? hours * Math.max(0, s.printer) / Math.max(1, s.life) : 0;
    var labor = Math.max(0, s.prep) * Math.max(0, s.rate);
    var mach = hours * Math.max(0, s.mach);

    var direct = fil + kwh + dep;
    var subtotal = direct + labor + mach;
    var defect = subtotal * Math.max(0, s.defect) / 100;
    var profit = (subtotal + defect) * Math.max(0, s.profit) / 100;
    var total = subtotal + defect + profit;

    // скидка применяется к цене заказчику, но не к себестоимости
    var discountPct = Math.min(90, Math.max(0, s.discount || 0));
    var discountSum = total * discountPct / 100;
    var totalAfter = total - discountSum;

    return {
      hours: hours,
      qty: qty,
      massTotal: massTotal,
      fil: fil, kwh: kwh, dep: dep, labor: labor, mach: mach,
      direct: direct,
      subtotal: subtotal,
      defect: defect,
      profit: profit,
      total: total,
      discountPct: discountPct,
      discountSum: discountSum,
      totalAfter: totalAfter,
      hasDiscount: discountPct > 0 && total > 0,
      perPiece: totalAfter / qty,
      self: direct,
      friend: direct * (1 + Math.max(0, s.defect) / 100) * 1.3,
      perHour: hours > 0 ? totalAfter / hours : 0,
      perGram: massTotal > 0 ? totalAfter / massTotal : 0,
      depPerHour: s.life > 0 ? Math.max(0, s.printer) / Math.max(1, s.life) : 0
    };
  }

  /* ================= отрисовка калькулятора ================= */

  var legendBuilt = false;

  function renderCalc() {
    var r = compute();
    var total = r.totalAfter;

    $("totalValue").textContent = nf0.format(Math.round(total));

    var oldNode = $("totalOld");
    if (oldNode) {
      if (r.hasDiscount) {
        oldNode.hidden = false;
        oldNode.innerHTML = "было <s>" + nf0.format(Math.round(r.total)) + " ₽</s> · скидка " +
          nf1.format(r.discountPct) + "%";
      } else {
        oldNode.hidden = true;
      }
    }

    if (r.qty > 1) {
      $("totalSub").innerHTML = "за " + r.qty + " шт · <b>" + rub(r.perPiece) + "</b> за штуку";
    } else {
      $("totalSub").innerHTML = "<b>" + nf1.format(r.massTotal) + " г</b> филамента · <b>" +
        nf1.format(r.hours) + " ч</b> печати";
    }

    if (!legendBuilt) {
      var frag = document.createDocumentFragment();
      SEGMENTS.forEach(function (seg) {
        var li = document.createElement("li");
        li.innerHTML = '<span class="dot" style="background:' + seg.color + '"></span>' +
          '<span class="name">' + seg.name + '</span>' +
          '<span class="val" data-val="' + seg.key + '"></span>' +
          '<span class="pct" data-pct="' + seg.key + '"></span>';
        frag.appendChild(li);
      });
      var tot = document.createElement("li");
      tot.className = "is-total";
      tot.innerHTML = '<span class="dot" style="background:transparent"></span>' +
        '<span class="name">Итого</span>' +
        '<span class="val" id="legendTotal"></span>' +
        '<span class="pct">100%</span>';
      frag.appendChild(tot);

      $("legend").innerHTML = "";
      $("legend").appendChild(frag);

      $("bar").innerHTML = SEGMENTS.map(function (seg) {
        return '<i data-bar="' + seg.key + '" style="background:' + seg.color + '"></i>';
      }).join("");

      legendBuilt = true;
    }

    var safe = total > 0 ? total : 1;
    SEGMENTS.forEach(function (seg) {
      var v = r[seg.key] || 0;
      var p = v / safe * 100;
      var valNode = $("legend").querySelector('[data-val="' + seg.key + '"]');
      var pctNode = $("legend").querySelector('[data-pct="' + seg.key + '"]');
      var barNode = $("bar").querySelector('[data-bar="' + seg.key + '"]');
      if (valNode) valNode.textContent = rub2(v);
      if (pctNode) pctNode.textContent = p < 0.05 && v > 0 ? "<0,1%" : nf1.format(p) + "%";
      if (barNode) {
        barNode.style.width = Math.max(0, p) + "%";
        barNode.style.opacity = v <= 0 ? "0" : "1";
      }
    });

    $("legendTotal").textContent = rub2(total);

    $("pSelf").textContent = rub2(r.self);
    $("pFriend").textContent = rub2(r.friend);
    $("pSale").textContent = rub2(total);
    $("mHour").textContent = rub(r.perHour);
    $("mGram").textContent = rub2(r.perGram);

    var mtv = $("mtValue"), mts = $("mtSale");
    if (mtv) mtv.textContent = nf0.format(Math.round(total));
    if (mts) mts.textContent = nf0.format(Math.round(total));

    $("wearMeta").textContent = "износ " + rub2(r.depPerHour) + "/ч";
    $("kwhMeta").textContent = r.kwh > 0 ? nf2.format(r.kwh) + " ₽ за печать" : "—";

    // подсказка
    var share = total > 0 ? r.kwh / total * 100 : 0;
    var diff = r.hours * state.watts / 1000 * 15 - r.kwh;
    var msg;
    if (share <= 0) {
      msg = "<b>Электричество не учтено</b> — проверьте мощность.";
    } else if (share < 2) {
      msg = "<b>Электричество — " + (share < 0.05 ? "<0,1" : nf1.format(share)) + "% цены.</b> Даже тариф 15 ₽/кВт·ч изменит итог на " + rub2(Math.max(0, diff)) + ".";
    } else if (share < 10) {
      msg = "<b>Электричество — " + nf1.format(share) + "%.</b> Заметно, но материал дороже.";
    } else {
      msg = "<b>Электричество — " + nf1.format(share) + "%.</b> Много для 3D-печати: проверьте мощность и время.";
    }
    $("insight").innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 16v-4"/><path d="M12 8h.01"/></svg><span>' + msg + "</span>";

    renderMaterialBlock(r);
  }

  function renderMaterialBlock(r) {
    var m = activeMaterial();
    var host = $("matCurrent");
    var spoolHost = $("spoolInfo");

    if (!m) {
      host.innerHTML = '<div class="mat__body"><div class="mat__name">Нет материала</div>' +
        '<div class="mat__sub">Добавьте профиль на вкладке «Материалы»</div></div>';
      spoolHost.innerHTML = "";
      return;
    }

    host.innerHTML =
      '<span class="mat__swatch" style="background:' + esc(m.color) + '"></span>' +
      '<span class="mat__body">' +
        '<span class="mat__name">' + esc(m.name) + '</span>' +
        '<span class="mat__sub">' + esc(m.type) + ' · ' + nf0.format(m.price) + ' ₽/кг' +
          (m.colorName ? " · " + esc(m.colorName) : "") + '</span>' +
      '</span>' +
      '<button class="btn btn--sm mat__change" type="button" data-goto="materials">Сменить</button>';

    // катушка
    var need = r.massTotal;
    var left = Math.max(0, m.left);
    var pctLeft = m.spool > 0 ? Math.min(100, left / m.spool * 100) : 0;
    var enough = left >= need;

    var barColor = pctLeft < 12 ? "var(--c-def)" : pctLeft < 35 ? "#FBBF24" : "var(--c-fil)";
    var hint;
    if (!enough) {
      var missing = need - left;
      hint = '<span class="bad">не хватает ' + nf0.format(Math.ceil(missing)) + ' г — докупите катушку</span>';
    } else if (pctLeft < 15) {
      hint = '<span class="warn">катушка почти пустая, хватит ещё на ' +
        Math.max(0, Math.floor((left - need) / Math.max(1, need))) + ' таких деталей</span>';
    } else {
      hint = "хватит ещё на " + Math.max(0, Math.floor((left - need) / Math.max(0.1, need))) + " таких деталей";
    }

    spoolHost.innerHTML =
      '<div class="spoolbar"><i style="width:' + pctLeft.toFixed(1) + '%;background:' + barColor + '"></i></div>' +
      '<div class="spoolmeta">' +
        '<span>остаток <b>' + nf0.format(left) + ' г</b> из ' + nf0.format(m.spool) + ' г</span>' +
        '<span>нужно <b>' + nf0.format(Math.ceil(need)) + ' г</b></span>' +
      '</div>' +
      '<div class="spoolmeta" style="margin-top:4px"><span>' + hint + '</span></div>';
  }

  /* ================= синхронизация полей ================= */

  var BINDINGS = [
    ["f-hours", "hours"],
    ["f-grams", "grams"],
    ["f-qty", "qty"],
    ["f-purge", "purge"],
    ["f-elec", "elec"],
    ["f-watts", "watts"],
    ["f-printer", "printer"],
    ["f-life", "life"],
    ["f-rate", "rate"],
    ["f-prep", "prep"],
    ["f-mach", "mach"],
    ["f-defect", "defect"],
    ["f-profit", "profit"],
    ["f-discount", "discount"]
  ];

  function syncInputs() {
    BINDINGS.forEach(function (pair) {
      var input = $(pair[0]);
      if (!input || document.activeElement === input) return;
      input.value = state[pair[1]];
    });
    qsa("[data-watts]").forEach(function (b) {
      b.setAttribute("aria-pressed", String(num(b.getAttribute("data-watts")) === state.watts));
    });
  }

  function bindInputs() {
    BINDINGS.forEach(function (pair) {
      var input = $(pair[0]);
      if (!input) return;
      input.addEventListener("input", function () {
        var key = pair[1];
        var v = num(input.value);
        if (key === "qty") v = Math.max(1, Math.floor(v || 1));
        if (key === "life") v = Math.max(1, Math.round(v || 1));
        state[key] = v;
        save();
        renderCalc();
        schedulePreview();
      });
      input.addEventListener("blur", function () { input.value = state[key]; });
    });

    qsa("[data-watts]").forEach(function (btn) {
      btn.addEventListener("click", function () {
        state.watts = num(btn.getAttribute("data-watts"));
        save();
        syncInputs();
        renderCalc();
        schedulePreview();
      });
    });
  }

  /* ================= вкладки ================= */

  function setView(name) {
    view = name;
    document.body.setAttribute("data-view", name);
    qsa(".view").forEach(function (v) { v.hidden = v.getAttribute("data-view") !== name; });
    qsa(".tab").forEach(function (t) { t.setAttribute("aria-selected", String(t.getAttribute("data-view") === name)); });

    if (name === "estimate") {
      syncDocInputs();
      syncAudience();
      renderPreview();
    }
    if (name === "materials") {
      renderMaterials();
    }
    if (name === "model" && window.PrintCost && window.PrintCost.stl) {
      window.PrintCost.stl.refresh();
    }
    window.scrollTo({ top: 0, behavior: "instant" in window ? "instant" : "auto" });
    save();
  }

  function bindNav() {
    qsa(".tab").forEach(function (t) {
      t.addEventListener("click", function () { setView(t.getAttribute("data-view")); });
    });
    qsa("[data-goto]").forEach(function (n) {
      n.addEventListener("click", function (e) {
        e.preventDefault();
        setView(n.getAttribute("data-goto"));
      });
    });
  }

  /* ================= материалы: список ================= */

  function renderMaterials() {
    var host = $("matsList");
    var empty = $("matsEmpty");

    if (!materials.length) {
      host.innerHTML = "";
      empty.hidden = false;
      $("spoolsSummary").textContent = "";
      return;
    }
    empty.hidden = true;

    host.innerHTML = materials.map(function (m) {
      var pct = m.spool > 0 ? Math.min(100, Math.max(0, m.left / m.spool * 100)) : 0;
      var barColor = pct < 12 ? "var(--c-def)" : pct < 35 ? "#FBBF24" : "var(--c-fil)";
      var isActive = m.id === state.activeMaterial;

      return '<article class="matcard' + (isActive ? " is-active" : "") + '" data-id="' + m.id + '">' +
        '<div class="matcard__top">' +
          '<span class="matcard__swatch" style="background:' + esc(m.color) + '"></span>' +
          '<span style="min-width:0;flex:1">' +
            '<span class="matcard__title">' + esc(m.name) + '</span>' +
            '<span class="matcard__type">' + esc(m.type) + (m.colorName ? " · " + esc(m.colorName) : "") + '</span>' +
          '</span>' +
          (isActive ? '<span class="badge">активен</span>' : "") +
        '</div>' +

        '<div class="matcard__nums">' +
          '<span class="matcard__num">Цена<b>' + nf0.format(m.price) + ' ₽/кг</b></span>' +
          '<span class="matcard__num">Остаток<b>' + nf0.format(m.left) + ' / ' + nf0.format(m.spool) + ' г</b></span>' +
        '</div>' +

        '<div class="spoolbar"><i style="width:' + pct.toFixed(1) + '%;background:' + barColor + '"></i></div>' +

        '<div class="matcard__actions">' +
          (isActive ? "" : '<button class="btn btn--sm" type="button" data-act="use">Использовать</button>') +
          '<button class="btn btn--sm" type="button" data-act="left">−100 г</button>' +
          '<button class="btn btn--sm" type="button" data-act="edit">Изменить</button>' +
          '<button class="btn btn--sm btn--danger" type="button" data-act="del">Удалить</button>' +
        '</div>' +
      '</article>';
    }).join("");

    var totalLeft = materials.reduce(function (s, m) { return s + m.left; }, 0);
    var totalAll = materials.reduce(function (s, m) { return s + m.spool; }, 0);
    var value = materials.reduce(function (s, m) { return s + (m.left / 1000) * m.price; }, 0);

    $("spoolsSummary").textContent = materials.length + " профилей · " +
      nf0.format(totalLeft) + " из " + nf0.format(totalAll) + " г на руках · " +
      nf0.format(value) + " ₽ в остатках";
  }

  function materialAction(id, act) {
    var idx = materials.findIndex(function (m) { return m.id === id; });
    if (idx < 0) return;
    var m = materials[idx];

    if (act === "use") {
      state.activeMaterial = m.id;
      save();
      renderMaterials();
      renderCalc();
      schedulePreview();
      if (window.PrintCost && window.PrintCost.stl) window.PrintCost.stl.refresh();
      toast("Активный материал: " + m.name);
      return;
    }

    if (act === "left") {
      m.left = Math.max(0, m.left - 100);
      saveMats();
      renderMaterials();
      renderCalc();
      schedulePreview();
      if (m.id === state.activeMaterial) toast("Остаток: " + nf0.format(m.left) + " г");
      return;
    }

    if (act === "edit") {
      openMatDialog(m);
      return;
    }

    if (act === "del") {
      if (!window.confirm("Удалить профиль «" + m.name + "»?")) return;
      materials.splice(idx, 1);
      if (state.activeMaterial === id) {
        state.activeMaterial = materials[0] ? materials[0].id : "";
        save();
      }
      saveMats();
      renderMaterials();
      renderCalc();
      schedulePreview();
      toast("Профиль удалён");
    }
  }

  /* ================= диалог материала ================= */

  var editingId = null;

  function openMatDialog(m) {
    editingId = m ? m.id : null;
    $("matDialogTitle").textContent = m ? "Изменить филамент" : "Новый филамент";
    $("m-name").value = m ? m.name : "";
    $("m-type").value = m ? m.type : "PLA";
    $("m-price").value = m ? m.price : 850;
    $("m-spool").value = m ? m.spool : 1000;
    $("m-left").value = m ? m.left : 1000;
    $("m-color").value = m ? m.color : "#10B981";
    $("m-colorname").value = m ? (m.colorName || "") : "";
    $("matDialog").showModal();
  }

  function saveMatFromDialog() {
    var data = {
      name: $("m-name").value.trim() || "Без названия",
      type: $("m-type").value,
      price: Math.max(0, num($("m-price").value)),
      spool: Math.max(1, Math.round(num($("m-spool").value))),
      left: Math.max(0, Math.round(num($("m-left").value))),
      color: $("m-color").value,
      colorName: $("m-colorname").value.trim()
    };

    if (editingId) {
      var idx = materials.findIndex(function (m) { return m.id === editingId; });
      if (idx >= 0) materials[idx] = Object.assign({}, materials[idx], data);
    } else {
      var m = Object.assign({ id: uid() }, data);
      materials.push(m);
      if (!state.activeMaterial) {
        state.activeMaterial = m.id;
        save();
      }
    }

    saveMats();
    $("matDialog").close();
    renderMaterials();
    renderCalc();
    schedulePreview();
    toast(editingId ? "Профиль обновлён" : "Профиль добавлен");
    editingId = null;
  }

  /* ================= смета ================= */

  var DOC_BINDINGS = [
    ["e-title", "title"],
    ["e-customer", "customer"],
    ["e-shop", "shop"],
    ["e-contact", "contact"],
    ["e-number", "number"],
    ["e-valid", "valid"],
    ["e-notes", "notes"]
  ];

  function syncDocInputs() {
    DOC_BINDINGS.forEach(function (pair) {
      var input = $(pair[0]);
      if (!input || document.activeElement === input) return;
      input.value = doc[pair[1]] || "";
    });
  }

  function bindDocInputs() {
    DOC_BINDINGS.forEach(function (pair) {
      var input = $(pair[0]);
      if (!input) return;
      var ev = input.tagName === "TEXTAREA" ? "input" : "input";
      input.addEventListener(ev, function () {
        doc[pair[1]] = input.value;
        saveDoc();
        schedulePreview();
      });
      input.addEventListener("change", function () {
        doc[pair[1]] = input.value;
        saveDoc();
        schedulePreview();
      });
    });
  }

  function estimateData() {
    var m = activeMaterial();
    var r = compute();
    var variant = doc.audience || "customer";
    var d = {
      variant: variant,
      // заказчику не подставляем бренд инструмента — только его мастерская
      shopName: doc.shop || (variant === "customer" ? "" : "PrintCost"),
      shopTagline: doc.shop ? "Расчёт стоимости 3D-печати" : (variant === "customer" ? "" : "Расчёт стоимости 3D-печати"),
      number: doc.number || "—",
      date: today(),
      title: doc.title || "Деталь без названия",
      materialName: m ? m.type : "",
      materialLine: m ? (m.name + " · " + nf0.format(m.price) + " ₽/кг") : "материал не выбран",
      materialColor: m ? m.color : "#10B981",
      customer: doc.customer,
      notes: doc.notes,
      validUntil: ruDate(doc.valid),
      contact: doc.contact,
      watts: state.watts,
      elec: state.elec,
      printer: state.printer,
      life: state.life,
      prep: state.prep,
      defect: state.defect,
      profit: state.profit,
      discount: state.discount || 0,
      calc: r
    };
    return d;
  }

  /* ---------- адресат сметы ---------- */

  function setAudience(name, silent) {
    if (name !== "self" && name !== "friend" && name !== "customer") name = "customer";
    doc.audience = name;
    saveDoc();
    syncAudience();
    if (!silent) {
      schedulePreview();
      toast("Смета: " + AUDIENCE[name].hint);
    }
  }

  function syncAudience() {
    var cur = doc.audience || "customer";
    qsa("[data-audience]").forEach(function (b) {
      var on = b.getAttribute("data-audience") === cur;
      b.setAttribute("aria-checked", String(on));
      b.classList.toggle("is-on", on);
    });
    var hint = $("audienceHint");
    if (hint) hint.textContent = AUDIENCE[cur].hint;
  }

  var previewTimer = null;
  function schedulePreview() {
    if (view !== "estimate") return;
    clearTimeout(previewTimer);
    previewTimer = setTimeout(renderPreview, 180);
  }

  function renderPreview() {
    var d = estimateData();
    var svg = window.PrintCost.estimate.build(d);
    $("preview").innerHTML = svg;
    $("previewMeta").textContent = "A4 · " + (doc.number || "без номера");
    lastEstimate = { data: d, svg: svg };
  }

  var lastEstimate = null;

  /* ================= история смет ================= */

  function loadHistory() {
    try {
      var raw = localStorage.getItem(KEY_HIST);
      var arr = raw ? JSON.parse(raw) : [];
      if (Array.isArray(arr)) {
        history = arr.filter(function (h) {
          return h && h.id && h.snapshot && typeof h.total === "number";
        });
      }
    } catch (e) { history = []; }
  }

  function saveHistory() {
    try {
      localStorage.setItem(KEY_HIST, JSON.stringify(history.slice(0, HIST_LIMIT)));
    } catch (e) {
      // переполнение хранилища — режем историю вдвое
      try {
        history = history.slice(0, Math.floor(history.length / 2));
        localStorage.setItem(KEY_HIST, JSON.stringify(history));
        toast("История сокращена: не хватило места");
      } catch (e2) {}
    }
  }

  function snapshotEntry() {
    var r = compute();
    var m = activeMaterial();
    return {
      id: "h" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      ts: Date.now(),
      number: doc.number || "",
      title: doc.title || "Деталь без названия",
      customer: doc.customer || "",
      audience: doc.audience || "customer",
      total: r.totalAfter,
      self: r.self,
      friend: r.friend,
      grams: Math.round(r.massTotal),
      hours: r.hours,
      material: m ? m.name : "",
      snapshot: {
        state: Object.assign({}, state),
        doc: Object.assign({}, doc)
      }
    };
  }

  function addHistory(silent) {
    var entry = snapshotEntry();
    // один и тот же номер сметы — обновляем, а не плодим дубли
    var dup = -1;
    for (var i = 0; i < history.length; i++) {
      if (history[i].number === entry.number && entry.number &&
          history[i].title === entry.title) { dup = i; break; }
    }
    if (dup >= 0) {
      entry.id = history[dup].id;
      history[dup] = entry;
    } else {
      history.unshift(entry);
    }
    history = history.slice(0, HIST_LIMIT);
    saveHistory();
    updateHistoryBadge();
    if (!silent) toast("Смета сохранена в историю");
    return entry;
  }

  function updateHistoryBadge() {
    var badge = $("histCount");
    if (badge) badge.textContent = history.length ? history.length + " шт." : "пусто";
    var btn = $("btnHistory");
    if (btn) btn.textContent = history.length ? "История · " + history.length : "История";
  }

  function fmtTs(ts) {
    var d = new Date(ts);
    var p = function (n) { return String(n).padStart(2, "0"); };
    return p(d.getDate()) + "." + p(d.getMonth() + 1) + "." + d.getFullYear() +
      " " + p(d.getHours()) + ":" + p(d.getMinutes());
  }

  var AUD_LABEL = { self: "Себе", friend: "Другу", customer: "Заказчику" };

  function renderHistory() {
    var list = $("histList");
    if (!list) return;
    var q = ($("histSearch").value || "").trim().toLowerCase();

    var rows = history.filter(function (h) {
      if (!q) return true;
      return (h.title + " " + h.customer + " " + h.number + " " + h.material + " " + fmtTs(h.ts))
        .toLowerCase().indexOf(q) > -1;
    });

    updateHistoryBadge();

    if (!rows.length) {
      list.innerHTML = '<div class="hist__empty">' +
        (history.length ? "Ничего не найдено" : "Пока пусто. Сохраните смету кнопкой ниже или скачайте любой формат.") +
        "</div>";
      return;
    }

    list.innerHTML = rows.map(function (h) {
      return '<article class="histitem" data-id="' + h.id + '">' +
        '<div class="histitem__main">' +
          '<div class="histitem__title">' + esc(h.title) + "</div>" +
          '<div class="histitem__meta">' + esc(fmtTs(h.ts)) +
            (h.number ? " · № " + esc(h.number) : "") +
            (h.customer ? " · " + esc(h.customer) : "") +
            " · " + (AUD_LABEL[h.audience] || "Заказчику") +
          "</div>" +
          '<div class="histitem__meta">' + nf0.format(h.grams) + " г · " +
            nf1.format(h.hours) + " ч" + (h.material ? " · " + esc(h.material) : "") + "</div>" +
        "</div>" +
        '<div class="histitem__sum">' +
          '<b>' + nf0.format(Math.round(h.total)) + " ₽</b>" +
          '<span class="histitem__self">себе ' + nf0.format(Math.round(h.self)) + " ₽</span>" +
        "</div>" +
        '<div class="histitem__act">' +
          '<button class="btn btn--sm" type="button" data-hist="open">Открыть</button>' +
          '<button class="btn btn--sm btn--danger" type="button" data-hist="del">×</button>' +
        "</div>" +
      "</article>";
    }).join("");
  }

  function openHistory() {
    renderHistory();
    var d = $("histDialog");
    if (d && !d.open) d.showModal();
    setTimeout(function () {
      var s = $("histSearch");
      if (s) s.focus();
    }, 60);
  }

  function restoreEntry(id) {
    var h = null;
    for (var i = 0; i < history.length; i++) if (history[i].id === id) { h = history[i]; break; }
    if (!h) return;

    // восстанавливаем состояние и шапку, но не трогаем склады материалов
    Object.keys(DEFAULTS).forEach(function (k) {
      if (typeof h.snapshot.state[k] === "number" && isFinite(h.snapshot.state[k])) {
        state[k] = h.snapshot.state[k];
      }
    });
    if (typeof h.snapshot.state.activeMaterial === "string" &&
        materials.some(function (m) { return m.id === h.snapshot.state.activeMaterial; })) {
      state.activeMaterial = h.snapshot.state.activeMaterial;
    }
    Object.keys(DEFAULT_DOC).forEach(function (k) {
      if (typeof h.snapshot.doc[k] === "string") doc[k] = h.snapshot.doc[k];
    });

    save();
    saveDoc();
    syncInputs();
    syncDocInputs();
    syncAudience();
    renderCalc();
    renderPreview();

    var d = $("histDialog");
    if (d && d.open) d.close();
    setView("estimate");
    toast("Смета восстановлена: " + h.title);
  }

  function deleteEntry(id) {
    history = history.filter(function (h) { return h.id !== id; });
    saveHistory();
    renderHistory();
    toast("Удалено из истории");
  }

  /* ================= импорт резервной копии ================= */

  function parseBackup(text) {
    var obj;
    try { obj = JSON.parse(text); } catch (e) {
      throw new Error("Файл не является JSON");
    }
    if (!obj || typeof obj !== "object") throw new Error("Пустой файл");
    if (obj.app !== "PrintCost") throw new Error("Это не резервная копия PrintCost");

    var out = { state: null, doc: null, materials: null, history: null };

    if (obj.state && typeof obj.state === "object") out.state = obj.state;
    if (obj.doc && typeof obj.doc === "object") out.doc = obj.doc;

    if (Array.isArray(obj.materials)) {
      out.materials = obj.materials.filter(function (m) {
        return m && typeof m === "object" && typeof m.price === "number" && isFinite(m.price);
      }).map(function (m) {
        return {
          id: typeof m.id === "string" && m.id ? m.id : uid(),
          name: String(m.name || "Без названия").slice(0, 80),
          type: String(m.type || "PLA").slice(0, 20),
          price: Math.max(0, num(m.price)),
          spool: Math.max(1, Math.round(num(m.spool) || 1000)),
          left: Math.max(0, Math.round(num(m.left) || 0)),
          color: /^#[0-9a-f]{6}$/i.test(m.color) ? m.color : "#10B981",
          colorName: String(m.colorName || "").slice(0, 30)
        };
      });
    }

    if (Array.isArray(obj.history)) {
      out.history = obj.history.filter(function (h) {
        return h && h.id && h.snapshot && typeof h.total === "number";
      });
    }

    if (!out.state && !out.doc && !out.materials) {
      throw new Error("В файле нет данных расчёта или материалов");
    }

    return out;
  }

  function applyBackup(b) {
    if (b.state) {
      Object.keys(DEFAULTS).forEach(function (k) {
        if (typeof b.state[k] === "number" && isFinite(b.state[k])) state[k] = b.state[k];
      });
      if (typeof b.state.activeMaterial === "string") state.activeMaterial = b.state.activeMaterial;
    }
    if (b.doc) {
      Object.keys(DEFAULT_DOC).forEach(function (k) {
        if (typeof b.doc[k] === "string") doc[k] = b.doc[k];
      });
    }
    if (b.materials) {
      if (!b.materials.length) {
        toast("В копии нет материалов — оставляю текущие");
      } else {
        materials = b.materials;
        saveMats();
      }
    }
    if (b.history && b.history.length) {
      // объединяем: старые записи + новые, без дублей по id
      var seen = {};
      var merged = [];
      b.history.concat(history).forEach(function (h) {
        if (seen[h.id]) return;
        seen[h.id] = 1;
        merged.push(h);
      });
      history = merged.slice(0, HIST_LIMIT);
      saveHistory();
      updateHistoryBadge();
    }

    if (!materials.length) materials = DEFAULT_MATERIALS.map(function (m) { return Object.assign({}, m); });
    if (!activeMaterial()) state.activeMaterial = materials[0] ? materials[0].id : "";

    save();
    saveDoc();
    syncInputs();
    syncDocInputs();
    syncAudience();
    renderCalc();
    renderMaterials();
    renderPreview();

    toast("Копия загружена");
  }

  function importFile(file) {
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) {
      toast("Файл больше 8 МБ — это не резервная копия");
      return;
    }
    var fr = new FileReader();
    fr.onload = function (e) {
      var b;
      try {
        b = parseBackup(String(e.target.result));
      } catch (err) {
        toast(err.message);
        return;
      }

      var parts = [];
      if (b.state) parts.push("расчёт");
      if (b.materials) parts.push(b.materials.length + " материалов");
      if (b.history) parts.push(b.history.length + " записей истории");
      if (b.doc) parts.push("шапку сметы");

      var okToApply = window.confirm(
        "Загрузить копию?\n\n" +
        "В файле: " + parts.join(", ") + ".\n\n" +
        "Текущий расчёт и профили будут заменены. История объединится."
      );
      if (!okToApply) return;
      applyBackup(b);
    };
    fr.onerror = function () { toast("Не удалось прочитать файл"); };
    fr.readAsText(file);
  }

  /* ================= экспорт ================= */

  function fileBase() {
    var t = (doc.title || "смета").replace(/[^\wа-яё\s-]/gi, "").trim().replace(/\s+/g, "-").toLowerCase();
    var n = (doc.number || "").replace(/[^\w-]/g, "");
    return "смета-" + (n ? n + "-" : "") + (t || "printcost");
  }

  function doExport(kind) {
    // всегда пересобираем смету из актуального состояния,
    // иначе можно скачать устаревший документ с другой вкладки
    syncDocInputs();
    renderPreview();
    var svg = lastEstimate.svg;
    var base = fileBase();
    var E = window.PrintCost.estimate;

    try {
      if (kind === "pdf") {
        addHistory(true);
        E.printSheet(svg);
        return;
      }
      if (kind === "png") {
        addHistory(true);
        toast("Готовлю картинку…");
        E.exportPNG(svg, base).then(function () {
          toast("PNG сохранён");
        }).catch(function () {
          toast("Не удалось создать PNG — попробуйте PDF");
        });
        return;
      }
      if (kind === "html") {
        addHistory(true);
        E.exportHTML(svg, base, "Смета № " + (doc.number || ""));
        toast("HTML сохранён");
        return;
      }
      if (kind === "svg") {
        addHistory(true);
        E.exportSVG(svg, base);
        toast("SVG сохранён");
        return;
      }
      if (kind === "csv") {
        addHistory(true);
        E.exportCSV(lastEstimate.data, base);
        toast("CSV сохранён");
        return;
      }
      if (kind === "json") {
        var dump = {
          app: "PrintCost",
          version: 4,
          exportedAt: new Date().toISOString(),
          doc: doc,
          state: state,
          materials: materials,
          history: history,
          estimate: lastEstimate.data
        };
        E.download(base + ".json", JSON.stringify(dump, null, 2), "application/json;charset=utf-8");
        toast("JSON сохранён");
        return;
      }
    } catch (err) {
      toast("Ошибка экспорта");
    }
  }

  /* ================= ссылка и сброс ================= */

  function share() {
    var payload = { s: state, d: doc, m: materials };
    var url = location.origin + location.pathname + "#p=" + encodeURIComponent(JSON.stringify(payload));
    if (url.length > 60000) {
      toast("Слишком большой расчёт для ссылки");
      return;
    }
    function ok() { toast("Ссылка скопирована"); }
    function fallback() {
      window.history.replaceState(null, "", "#p=" + encodeURIComponent(JSON.stringify(payload)));
      toast("Ссылка в адресной строке");
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(ok, fallback);
    } else {
      fallback();
    }
  }

  function loadFromHash() {
    if (!location.hash || location.hash.indexOf("#p=") !== 0) return false;
    try {
      var data = JSON.parse(decodeURIComponent(location.hash.slice(3)));
      if (data.s) {
        Object.keys(DEFAULTS).forEach(function (k) {
          if (typeof data.s[k] === "number" && isFinite(data.s[k])) state[k] = data.s[k];
          if (k === "activeMaterial" && typeof data.s[k] === "string") state[k] = data.s[k];
        });
      }
      if (Array.isArray(data.m) && data.m.length) {
        materials = data.m.filter(function (m) { return m && m.id && typeof m.price === "number"; });
      }
      if (data.d) {
        Object.keys(DEFAULT_DOC).forEach(function (k) {
          if (typeof data.d[k] === "string") doc[k] = data.d[k];
        });
      }
      return true;
    } catch (e) { return false; }
  }

  /* ================= хранилище ================= */

  function save() {
    try { localStorage.setItem(KEY_STATE, JSON.stringify({ state: state, view: view })); } catch (e) {}
  }
  function saveMats() {
    try { localStorage.setItem(KEY_MATS, JSON.stringify(materials)); } catch (e) {}
  }
  function saveDoc() {
    try { localStorage.setItem(KEY_DOC, JSON.stringify(doc)); } catch (e) {}
  }

  function load() {
    try {
      var rawState = localStorage.getItem(KEY_STATE);
      if (rawState) {
        var p = JSON.parse(rawState);
        if (p.state) {
          Object.keys(DEFAULTS).forEach(function (k) {
            if (typeof p.state[k] === "number" && isFinite(p.state[k])) state[k] = p.state[k];
          });
          if (typeof p.state.activeMaterial === "string") state.activeMaterial = p.state.activeMaterial;
        }
      }

      var rawMats = localStorage.getItem(KEY_MATS);
      if (rawMats) {
        var m = JSON.parse(rawMats);
        if (Array.isArray(m) && m.length) materials = m;
      } else {
        materials = DEFAULT_MATERIALS.map(function (m) { return Object.assign({}, m); });
      }

      var rawDoc = localStorage.getItem(KEY_DOC);
      if (rawDoc) {
        var d = JSON.parse(rawDoc);
        Object.keys(DEFAULT_DOC).forEach(function (k) {
          if (typeof d[k] === "string") doc[k] = d[k];
        });
      }
    } catch (e) {
      materials = DEFAULT_MATERIALS.map(function (m) { return Object.assign({}, m); });
    }

    if (!materials.length) materials = DEFAULT_MATERIALS.map(function (m) { return Object.assign({}, m); });
    if (!state.activeMaterial || !activeMaterial()) {
      state.activeMaterial = materials[0] ? materials[0].id : "";
    }

    if (!doc.number) {
      var n = Number(localStorage.getItem("printcost.counter") || 0) + 1;
      doc.number = String(new Date().getFullYear()) + "-" + String(n).padStart(3, "0");
      try { localStorage.setItem("printcost.counter", String(n)); } catch (e) {}
    }
  }

  function resetAll() {
    if (!window.confirm("Сбросить расчёт и настройки сметы? Профили материалов сохранятся.")) return;
    state = Object.assign({}, DEFAULTS);
    doc = Object.assign({}, DEFAULT_DOC);
    if (materials.length) state.activeMaterial = materials[0].id;
    save();
    saveDoc();
    syncInputs();
    syncDocInputs();
    syncAudience();
    renderCalc();
    renderMaterials();
    if (view === "estimate") renderPreview();
    toast("Значения сброшены");
  }

  /* ================= тост ================= */

  var toastTimer = null;
  function toast(text) {
    var el = $("toast");
    el.textContent = text;
    el.classList.add("on");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.classList.remove("on"); }, 2400);
  }

  /* ================= старт ================= */

  function boot() {
    load();
    loadHistory();
    loadFromHash();

    bindInputs();
    bindNav();
    bindDocInputs();

    syncInputs();
    syncDocInputs();
    syncAudience();

    renderCalc();
    renderMaterials();

    $("btnShare").addEventListener("click", share);
    $("btnReset").addEventListener("click", resetAll);

    $("addMaterial").addEventListener("click", function () { openMatDialog(null); });
    var addFirst = $("addFirst");
    if (addFirst) addFirst.addEventListener("click", function () { openMatDialog(null); });

    $("matForm").addEventListener("submit", function (e) {
      e.preventDefault();
      saveMatFromDialog();
    });
    $("matCancel").addEventListener("click", function () {
      editingId = null;
      $("matDialog").close();
    });

    $("matsList").addEventListener("click", function (e) {
      var btn = e.target.closest("[data-act]");
      if (!btn) return;
      var card = e.target.closest("[data-id]");
      if (!card) return;
      materialAction(card.getAttribute("data-id"), btn.getAttribute("data-act"));
    });

    qsa("[data-export]").forEach(function (btn) {
      btn.addEventListener("click", function () { doExport(btn.getAttribute("data-export")); });
    });

    qsa("[data-audience]").forEach(function (btn) {
      btn.addEventListener("click", function () { setAudience(btn.getAttribute("data-audience")); });
    });

    /* ---- история ---- */
    updateHistoryBadge();

    var btnHist = $("btnHistory");
    if (btnHist) btnHist.addEventListener("click", openHistory);

    var histClose = $("histClose");
    if (histClose) histClose.addEventListener("click", function () { $("histDialog").close(); });

    var histSearch = $("histSearch");
    if (histSearch) {
      histSearch.addEventListener("input", renderHistory);
      histSearch.addEventListener("keydown", function (e) {
        if (e.key === "Escape") { e.stopPropagation(); $("histDialog").close(); }
      });
    }

    var histList = $("histList");
    if (histList) {
      histList.addEventListener("click", function (e) {
        var b = e.target.closest("[data-hist]");
        if (!b) return;
        var card = e.target.closest("[data-id]");
        if (!card) return;
        var id = card.getAttribute("data-id");
        if (b.getAttribute("data-hist") === "open") restoreEntry(id);
        else deleteEntry(id);
      });
    }

    var histClear = $("histClear");
    if (histClear) histClear.addEventListener("click", function () {
      if (!history.length) { toast("История пуста"); return; }
      if (!window.confirm("Удалить все записи истории? Отменить будет нельзя.")) return;
      history = [];
      saveHistory();
      renderHistory();
      toast("История очищена");
    });

    var btnSaveHist = $("btnSaveHist");
    if (btnSaveHist) btnSaveHist.addEventListener("click", function () {
      var entry = addHistory(false);
      renderHistory();
      toast("Сохранено: " + entry.title + " · " + nf0.format(Math.round(entry.total)) + " ₽");
    });

    /* ---- импорт ---- */
    var btnImport = $("btnImport");
    var importFileInput = $("importFile");
    if (btnImport && importFileInput) {
      btnImport.addEventListener("click", function () { importFileInput.click(); });
      importFileInput.addEventListener("change", function () {
        if (this.files && this.files[0]) importFile(this.files[0]);
        this.value = "";
      });
    }

    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && $("matDialog").open) {
        editingId = null;
        $("matDialog").close();
      }
    });

    // синхронизация между вкладками
    window.addEventListener("storage", function (e) {
      if (e.key === KEY_MATS || e.key === KEY_STATE) {
        load();
        syncInputs();
        renderCalc();
        renderMaterials();
      }
    });

    setView(view);
    renderPreview();

    /* ---- мост для модуля STL ---- */
    window.PrintCost = window.PrintCost || {};
    window.PrintCost.api = {
      material: activeMaterial,
      price: activePrice,
      setGrams: function (g) {
        state.grams = Math.max(0, Math.round(g));
        save();
        syncInputs();
        renderCalc();
        schedulePreview();
      },
      setHours: function (h) {
        state.hours = Math.max(0, Math.round(h * 100) / 100);
        save();
        syncInputs();
        renderCalc();
        schedulePreview();
      },
      toast: toast,
      goView: setView
    };

    if (window.PrintCost.stl && window.PrintCost.stl.init) {
      try { window.PrintCost.stl.init(); } catch (e) { /* модуль не критичен */ }
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot);
  } else {
    boot();
  }
})();


