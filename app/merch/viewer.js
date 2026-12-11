import { brandColor } from "../../lib/archive/brand-colors";

export function mountMerchViewer(root, catalog, photoList, styles) {
  const { rows, stats, sources, kinds, roles } = catalog;
  const el = (id) => root.querySelector("#" + id);
  const controllers = new AbortController();
  const on = (target, event, listener) =>
    target.addEventListener(event, listener, { signal: controllers.signal });
  function webLink(value) {
    try {
      const url = new URL(value);
      return /^https?:$/.test(url.protocol) ? url.href : "";
    } catch {
      return "";
    }
  }
  const esc = (value) =>
    String(value ?? "").replace(
      /[&<>"']/g,
      (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
    );
  const clean = (v) =>
    String(v ?? "")
      .normalize("NFKC")
      .toLocaleLowerCase("zh-CN")
      .replace(/\s+/g, " ")
      .trim();
  const sortText = new Intl.Collator("zh-Hans-CN", { numeric: true }).compare;
  const unique = (values) => [...new Set(values.filter(Boolean))];
  const countProjects = (rs) => new Set(rs.map((r) => r.caseId)).size;
  const labelEntity = (r) => r.entity || "未注明合作对象";
  const termOf = (r, mode) => (mode === "form" ? r.form : labelEntity(r));
  const records = new Map(rows.map((r) => [r.rowId, r]));
  const dateOf = (r) =>
    r.date || (r.month ? [r.year, String(r.month).padStart(2, "0")].join("-") : String(r.year));
  const years = unique(rows.map((r) => r.year)).sort((a, b) => b - a);
  const period = years.length > 1 ? `${years.at(-1)}—${years[0]}` : String(years[0] ?? "");
  const sorted = [...rows].sort(
    (a, b) =>
      sortText(dateOf(b), dateOf(a)) || sortText(a.brand, b.brand) || sortText(a.title, b.title),
  );
  const searchable = new Map(
    rows.map((r) => [
      r.rowId,
      clean(
        [
          r.name,
          r.form,
          r.kind,
          labelEntity(r),
          r.entityType,
          r.brand,
          r.title,
          r.access,
          r.channel,
          r.evidenceText,
          r.notes,
          r.caseId,
          dateOf(r),
        ].join(" "),
      ),
    ]),
  );
  const state = {
    mode: "entity",
    picks: { entity: "《画江湖之不良人》", form: "冰箱贴" },
    page: 1,
  };
  const photosById = new Map(photoList.map((p) => [p.id, p]));
  const photosByCase = new Map();
  for (const photo of photoList) {
    if (!photosByCase.has(photo.caseId)) photosByCase.set(photo.caseId, []);
    photosByCase.get(photo.caseId).push(photo);
  }
  const itemPictures = (r) =>
    (photosByCase.get(r.caseId) || []).filter((p) => p.itemNames.includes(r.name));
  const groupPictures = (r) => photosByCase.get(r.caseId) || [];
  const pictureScope = (p) => (p.itemNames.length ? "物品对照图" : "项目配图");
  function photoURL(photo, thumbnail = false) {
    return "/api/merch/photo/" + encodeURIComponent(photo.id) + (thumbnail ? "?size=thumb" : "");
  }
  function photoButton(p, compact = false) {
    const alt = esc(p.caption);
    return (
      '<button type="button" class="' +
      (compact ? "object-thumb" : "photo-button") +
      '" data-photo="' +
      esc(p.id) +
      '" aria-label="放大图片：' +
      alt +
      '"><img loading="lazy" decoding="async" alt="' +
      alt +
      '" src="' +
      photoURL(p, true) +
      '">' +
      (compact
        ? ""
        : '<span class="photo-caption"><small>' + pictureScope(p) + "</small>" + alt + "</span>") +
      "</button>"
    );
  }
  function galleryStrip(rs) {
    const current = new Set(rs.map((r) => r.name));
    const images = groupPictures(rs[0]).filter((p) =>
      p.itemNames.length
        ? p.itemNames.some((v) => current.has(v))
        : el("hasPhoto").value !== "item",
    );
    if (!images.length) return "";
    return (
      '<div class="photo-strip" aria-label="本项目图片">' +
      images.map((p) => photoButton(p)).join("") +
      "</div>"
    );
  }
  function imageForName(r) {
    const p = itemPictures(r)[0];
    return p ? photoButton(p, true) : "";
  }
  function openPhoto(id) {
    const p = photosById.get(id);
    if (!p) return;
    const scope = pictureScope(p),
      dialog = el("photoDialog"),
      viewer = el("photoViewer");
    el("photoTitle").textContent = p.caption;
    viewer.removeAttribute("src");
    viewer.alt = "正在加载：" + p.caption;
    viewer.src = photoURL(p);
    viewer.onload = () => {
      viewer.alt = p.caption;
    };
    viewer.onerror = () => {
      viewer.alt = "图片加载失败：" + p.caption;
    };
    el("photoInfo").textContent = [p.brand, p.title, scope].join(" · ");
    el("photoCredit").textContent = "图片出处　" + p.credit;
    el("depicted").textContent = p.itemNames.length
      ? "可辨认物品　" + p.itemNames.join("、")
      : "该图用于查看活动整体。";
    const pageLink = webLink(p.page);
    el("photoPage").hidden = !pageLink;
    if (pageLink) {
      el("photoPage").href = pageLink;
      el("photoPage").textContent = p.url ? "查看刊图原文 ↗" : "查看项目原文 ↗";
    } else {
      el("photoPage").removeAttribute("href");
    }
    const original = webLink(p.url);
    el("imageLink").hidden = !original;
    if (original) el("imageLink").href = original;
    else el("imageLink").removeAttribute("href");
    if (!dialog.open) dialog.showModal();
    dialog.scrollTop = 0;
  }
  on(el("photoClose"), "click", () => el("photoDialog").close());
  on(el("photoDialog"), "click", (e) => {
    if (e.target !== el("photoDialog")) return;
    const b = e.target.getBoundingClientRect();
    if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom)
      e.target.close();
  });
  for (const container of [el("output"), el("dialogBody")])
    on(container, "click", (e) => {
      const b = e.target.closest("button[data-photo]");
      if (b) openPhoto(b.dataset.photo);
    });
  function photoFilter(r) {
    const f = el("hasPhoto").value;
    return !f || (f === "item" ? itemPictures(r).length > 0 : groupPictures(r).length > 0);
  }
  function photoResults(rs) {
    const scope = el("hasPhoto").value;
    const visibleByCase = new Map();
    for (const r of rs) {
      if (!visibleByCase.has(r.caseId)) visibleByCase.set(r.caseId, new Set());
      visibleByCase.get(r.caseId).add(r.name);
    }
    return photoList.filter((p) => {
      const names = visibleByCase.get(p.caseId);
      return (
        names && (p.itemNames.length ? p.itemNames.some((n) => names.has(n)) : scope !== "item")
      );
    });
  }
  function renderPhotoWall(matches) {
    const photos = photoResults(matches);
    const projects = new Set(photos.map((p) => p.caseId));
    shown = matches.filter((r) => projects.has(r.caseId));
    groups = [];
    const totalPages = Math.ceil(photos.length / 18);
    if (!photos.length) {
      el("output").innerHTML =
        '<div class="empty ax-empty ' +
        styles.empty +
        '"><strong>当前筛选没有已收录的图片</strong><p>可以换个关键词或清除筛选。</p><button class="action" data-reset type="button">清除筛选</button></div>';
      el("ann").textContent = "没有匹配图片";
      return;
    }
    state.page = Math.max(1, Math.min(state.page, totalPages));
    const cards = photos
      .slice((state.page - 1) * 18, state.page * 18)
      .map(
        (p) =>
          '<figure class="image-card">' +
          photoButton(p) +
          "<figcaption>" +
          esc(p.brand) +
          " · " +
          esc(p.title) +
          "</figcaption></figure>",
      );
    el("output").innerHTML =
      '<div class="dossier ax-sheet ' +
      styles.sheet +
      '"><div class="result-head"><div><h2>周边图鉴</h2><div class="result-meta">' +
      photos.length +
      " 张图片 · " +
      projects.size +
      ' 个项目</div></div></div><div class="photo-wall">' +
      cards.join("") +
      "</div>" +
      paging(totalPages) +
      "</div>";
    el("ann").textContent = photos.length + " 张图片，第 " + state.page + " 页";
  }
  const tabs = [...root.querySelectorAll(".tab")];
  let shown = [],
    groups = [];
  const chooseStrings = (items, selected) =>
    items
      .map(
        (v) =>
          '<option value="' +
          esc(v) +
          '"' +
          (selected === v ? " selected" : "") +
          ">" +
          esc(v) +
          "</option>",
      )
      .join("");
  const selectors = {
    brand: ["全部茶饮品牌", unique(rows.map((r) => r.brand)).sort(sortText)],
    year: ["全部年份", years.map(String)],
    kind: ["全部物料性质", kinds],
    role: ["全部对象类型", roles.filter((v) => rows.some((r) => r.entityType === v))],
  };
  for (const [id, [prompt, options]] of Object.entries(selectors)) {
    const selector = el(id);
    selector.innerHTML = '<option value="">' + esc(prompt) + "</option>" + chooseStrings(options);
    on(selector, "change", () => {
      state.page = 1;
      render();
    });
  }
  el("period").textContent = period;
  el("period").hidden = !period;
  el("metrics").innerHTML = [
    [stats.brands, "个品牌"],
    [stats.coveredCases, "个项目"],
    [stats.rows, "条物品记录"],
    [photoList.length, "张图片"],
  ]
    .map(([n, label]) => "<span><b>" + n + "</b>" + label + "</span>")
    .join("");
  el("foot").textContent =
    "已配图 " +
    new Set(photoList.map((p) => p.caseId)).size +
    " 个项目，共 " +
    photoList.length +
    " 张。点击图片可放大查看物品、项目和图片出处。";
  function allMatching() {
    const words = clean(el("query").value).split(" ").filter(Boolean);
    return sorted.filter(
      (r) =>
        (!el("brand").value || r.brand === el("brand").value) &&
        (!el("year").value || String(r.year) === el("year").value) &&
        (!el("kind").value || r.kind === el("kind").value) &&
        (!el("role").value || r.entityType === el("role").value) &&
        photoFilter(r) &&
        words.every((w) => searchable.get(r.rowId).includes(w)),
    );
  }
  function getGroups(rs) {
    const by = new Map();
    for (const r of rs) {
      const term = termOf(r, state.mode);
      if (!by.has(term)) by.set(term, []);
      by.get(term).push(r);
    }
    const featured = state.mode === "entity" ? "《画江湖之不良人》" : "冰箱贴";
    const rank = (key) => (key === featured ? -1 : key === "未注明合作对象" ? 1 : 0);
    return [...by]
      .map(([key, items]) => ({ key, items, count: countProjects(items) }))
      .sort(
        (a, b) =>
          rank(a.key) - rank(b.key) ||
          b.count - a.count ||
          b.items.length - a.items.length ||
          sortText(a.key, b.key),
      );
  }
  function changeMode(mode) {
    state.mode = mode;
    state.page = 1;
    render();
  }
  function pointTo(mode, value) {
    state.picks[mode] = value;
    changeMode(mode);
    const chosen = el("indexList").querySelector(".chosen");
    if (chosen)
      el("indexList").scrollTop +=
        chosen.getBoundingClientRect().top - el("indexList").getBoundingClientRect().top - 50;
  }
  function reset() {
    el("query").value = "";
    el("hasPhoto").value = "";
    for (const id of Object.keys(selectors)) el(id).value = "";
    state.page = 1;
    render();
  }
  function groupOnCases(rs) {
    const map = new Map();
    for (const r of rs) {
      if (!map.has(r.caseId)) map.set(r.caseId, []);
      map.get(r.caseId).push(r);
    }
    return [...map.values()];
  }
  function kindTag(r) {
    return '<span class="label k' + kinds.indexOf(r.kind) + '">' + esc(r.kind) + "</span>";
  }
  function evidenceButton(r) {
    return (
      '<button type="button" class="source-btn" data-proof="' +
      r.rowId +
      '" aria-label="查看' +
      esc(r.name) +
      '的依据">看依据</button>'
    );
  }
  function availability(r) {
    if (r.access) return r.access;
    if (r.channel) return "渠道或地点 · " + r.channel;
    return r.kind === "活动物料" ? "投放方式未披露" : "获得方式未披露";
  }
  function card(rs) {
    const r = rs[0];
    const subject = unique(rs.map(labelEntity)).join("、");
    const meta =
      '<span class="brand-dot" aria-hidden="true" style="--brand-color:' +
      brandColor(r.brand) +
      '"></span><strong>' +
      esc(r.brand) +
      '</strong><time class="case-date">' +
      esc(dateOf(r)) +
      '</time><span class="case-count">' +
      rs.length +
      " 条物品记录</span>";
    return (
      '<article class="case"><header class="case-top"><div class="case-meta">' +
      meta +
      "</div><h3>" +
      esc(r.title) +
      "</h3>" +
      (state.mode === "form" ? '<div class="case-sub">合作对象 · ' + esc(subject) + "</div>" : "") +
      "</header>" +
      galleryStrip(rs) +
      '<ul class="case-list">' +
      rs
        .map(
          (v) =>
            '<li class="item"><div class="item-identity">' +
            imageForName(v) +
            '<div class="item-name">' +
            esc(v.name) +
            " " +
            kindTag(v) +
            '</div></div><div class="access' +
            (v.access ? "" : " unknown") +
            '">' +
            esc(availability(v)) +
            "</div>" +
            evidenceButton(v) +
            "</li>",
        )
        .join("") +
      "</ul></article>"
    );
  }
  function table(rs) {
    return (
      '<div class="listtable-wrap" tabindex="0" aria-label="周边明细，可横向滚动"><table class="listtable"><thead><tr><th>物品 / 品类</th><th>品牌 / 项目</th><th>IP 或合作对象</th><th>获得方式或渠道</th><th>依据</th></tr></thead><tbody>' +
      rs
        .map(
          (r) =>
            '<tr><td><div class="item-identity">' +
            imageForName(r) +
            "<div><strong>" +
            esc(r.name) +
            "</strong><small>" +
            esc(r.form) +
            " · " +
            esc(r.kind) +
            "</small></div></div></td><td>" +
            esc(r.brand) +
            "<small>" +
            esc(r.title) +
            " · " +
            esc(dateOf(r)) +
            "</small></td><td>" +
            esc(labelEntity(r)) +
            "</td><td>" +
            esc(availability(r)) +
            "</td><td>" +
            evidenceButton(r) +
            "</td></tr>",
        )
        .join("") +
      "</tbody></table></div>"
    );
  }
  function paging(total) {
    return total > 1
      ? '<nav class="pager" aria-label="结果翻页"><button class="action" type="button" data-page="-1" ' +
          (state.page === 1 ? "disabled" : "") +
          ">上一页</button><span>第 " +
          state.page +
          " / " +
          total +
          ' 页</span><button class="action" type="button" data-page="1" ' +
          (state.page === total ? "disabled" : "") +
          ">下一页</button></nav>"
      : "";
  }
  function render() {
    const matches = allMatching();
    const mode = state.mode,
      isAll = mode === "all" || mode === "photos",
      isEntity = mode === "entity";
    tabs.forEach((b) => {
      const on = mode === b.dataset.mode;
      b.setAttribute("aria-selected", on);
      b.tabIndex = on ? 0 : -1;
      el("output").setAttribute("aria-labelledby", "tab-" + mode);
    });
    el("reset").hidden =
      !el("query").value &&
      !el("hasPhoto").value &&
      Object.keys(selectors).every((id) => !el(id).value);
    el("index").hidden = isAll;
    el("mobwrap").hidden = isAll || !matches.length;
    el("viewarea").classList.toggle("flat", isAll);
    if (mode === "photos") {
      renderPhotoWall(matches);
      return;
    }
    let title = "全部周边清单";
    if (isAll) {
      shown = matches;
      groups = [];
    } else {
      groups = getGroups(matches);
      let current = groups.find((g) => g.key === state.picks[mode]) || groups[0];
      if (current) state.picks[mode] = current.key;
      shown = current?.items || [];
      title = current?.key || "";
      const groupTitle = isEntity ? "合作对象" : "周边品类";
      el("indexTitle").textContent = groupTitle + "索引";
      el("indexCount").textContent = groups.length + " 项";
      el("moblabel").textContent = "选择" + groupTitle;
      el("indexList").innerHTML = groups
        .map((g, i) => {
          const brands = unique(g.items.map((r) => r.brand)).join("、");
          return (
            '<button type="button" data-group="' +
            i +
            '" aria-pressed="' +
            (g === current) +
            '" class="index-entry' +
            (g === current ? " chosen" : "") +
            '"><span><span class="idx-name">' +
            esc(g.key) +
            '</span><span class="idx-brands">' +
            esc(brands) +
            '</span></span><small aria-label="' +
            g.count +
            ' 个项目">' +
            g.count +
            "</small></button>"
          );
        })
        .join("");
      el("mobilePick").innerHTML = groups
        .map(
          (g, i) =>
            '<option value="' +
            i +
            '"' +
            (g === current ? " selected" : "") +
            ">" +
            esc(g.key) +
            "（" +
            g.count +
            " 个项目）</option>",
        )
        .join("");
    }
    if (!shown.length) {
      el("output").innerHTML =
        '<div class="empty ax-empty ' +
        styles.empty +
        '"><strong>没有找到匹配的物品</strong><p>可以换个物品名称，或清除筛选后重新查找。</p><button class="action" data-reset type="button">清除筛选</button></div>';
      el("ann").textContent = "没有匹配结果";
      return;
    }
    const projects = groupOnCases(shown);
    const units = isAll ? shown : projects,
      pageSize = isAll ? 25 : 7;
    const pages = Math.ceil(units.length / pageSize);
    state.page = Math.max(1, Math.min(pages, state.page));
    const visible = units.slice((state.page - 1) * pageSize, state.page * pageSize);
    const roleText = isEntity ? unique(shown.map((r) => r.entityType)).join("、") : "";
    const brands = unique(shown.map((r) => r.brand));
    const facts = [
      roleText,
      brands.length + " 个品牌",
      projects.length + " 个项目",
      shown.length + " 条物品记录",
    ].filter(Boolean);
    const meta = facts.join(" · ");
    const metaHtml = facts.map((v) => "<span>" + esc(v) + "</span>").join("");
    let result =
      '<div class="result-head"><div><h2>' +
      esc(title) +
      '</h2><div class="result-meta">' +
      metaHtml +
      '</div></div><button class="action" data-export type="button"><span class="dl-icon" aria-hidden="true">↓</span> 导出当前结果</button></div>';
    if (isEntity) {
      const forms = unique(shown.map((r) => r.form)).sort(sortText);
      result +=
        '<div class="forms"><span class="chip-note">反查品类</span>' +
        forms
          .map(
            (f) =>
              '<button class="formlink" data-form="' +
              esc(f) +
              '" type="button">' +
              esc(f) +
              "</button>",
          )
          .join("") +
        "</div>";
      const related = groups.filter(
        (g) => g.key !== title && title.match(/^《.*》$/) && g.key.includes(title),
      );
      if (related.length)
        result +=
          '<div class="forms"><span class="chip-note">同 IP 联合署名</span>' +
          related
            .map(
              (g) =>
                '<button class="formlink" data-related="' +
                esc(g.key) +
                '" type="button">' +
                esc(g.key) +
                "</button>",
            )
            .join("") +
          "</div>";
    }
    if (!isAll && !isEntity) {
      const partners = unique(shown.map(labelEntity))
        .filter((v) => v !== "未注明合作对象")
        .sort(sortText);
      if (partners.length)
        result +=
          '<div class="forms"><span class="chip-note">查看合作对象</span>' +
          partners
            .slice(0, 8)
            .map(
              (v) =>
                '<button class="formlink" data-related="' +
                esc(v) +
                '" type="button">' +
                esc(v) +
                "</button>",
            )
            .join("") +
          (partners.length > 8
            ? '<span class="chip-note">等 ' + partners.length + " 个</span>"
            : "") +
          "</div>";
    }
    result += isAll ? table(visible) : visible.map(card).join("");
    el("output").innerHTML =
      '<div class="dossier ax-sheet ' + styles.sheet + '">' + result + paging(pages) + "</div>";
    el("ann").textContent = title + "，" + meta + "，第 " + state.page + " 页";
  }
  function showDialog(title, html) {
    el("dialogTitle").textContent = title;
    el("dialogBody").innerHTML = html;
    el("dialog").showModal();
    el("dialog").scrollTop = 0;
  }
  function showProof(r) {
    if (!r) return;
    const fields = [
      ["项目", r.title],
      ["案例编号", r.caseId],
      ["品牌 / 项目日期", r.brand + " · " + dateOf(r)],
      ["联名对象", labelEntity(r) + " · " + r.entityType],
      ["品类与性质", r.form + " · " + r.kind],
      ["获得方式", r.access || "来源未说明"],
      ["渠道或地点", r.channel || "来源未说明"],
    ];
    const pictured = itemPictures(r);
    let details =
      (pictured.length
        ? '<div class="photo-strip proof-photos">' +
          pictured.map((p) => photoButton(p)).join("") +
          "</div>"
        : "") +
      '<dl class="details">' +
      fields.map(([n, v]) => "<dt>" + esc(n) + "</dt><dd>" + esc(v) + "</dd>").join("") +
      "</dl><h3>物品依据摘要</h3><p>" +
      esc(r.evidenceText) +
      "</p>";
    if (r.notes) details += "<h3>记录备注</h3><p>" + esc(r.notes) + "</p>";
    details +=
      '<h3>来源原文</h3><ul class="origins">' +
      r.evidenceUrls
        .map((url) => {
          const s = sources[url] || {};
          return (
            '<li><a href="' +
            esc(webLink(url)) +
            '" target="_blank" rel="noopener noreferrer">' +
            esc(s.title || s.publisher || url) +
            " ↗</a><small>" +
            esc([s.publisher, s.publishedDate].filter(Boolean).join(" · ")) +
            "</small></li>"
          );
        })
        .join("") +
      "</ul>";
    showDialog(r.name, details);
  }
  function download() {
    if (!shown.length) return;
    const header = [
      "案例编号",
      "项目日期",
      "品牌",
      "项目",
      "IP 或合作对象",
      "对象类型",
      "物品名称",
      "品类",
      "物料性质",
      "获得方式",
      "渠道或地点",
      "依据摘要",
      "备注",
      "来源原文",
    ];
    const body = shown.map((r) => [
      r.caseId,
      dateOf(r),
      r.brand,
      r.title,
      r.entity || "",
      r.entityType,
      r.name,
      r.form,
      r.kind,
      r.access,
      r.channel,
      r.evidenceText,
      r.notes,
      r.evidenceUrls.join(" | "),
    ]);
    const cell = (v) => {
      let s = String(v ?? "");
      if (/^[=+@\-\t\r]/.test(s)) s = "'" + s;
      return '"' + s.replaceAll('"', '""') + '"';
    };
    const csv = [header, ...body].map((a) => a.map(cell).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download =
      "AUSPEX-周边-" +
      (state.mode === "all" ? "全部清单" : state.picks[state.mode] || "当前结果").replace(
        /[\\/:*?"<>|]/g,
        "-",
      ) +
      ".csv";
    root.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }
  on(el("about"), "click", () => {
    const counts = kinds.map((k) => k + " " + stats.kindCounts[k] + " 条").join("，");
    const imageProjects = new Set(photoList.map((p) => p.caseId)).size;
    const imageItems = new Set(photoList.flatMap((p) => p.itemNames.map((n) => p.caseId + "|" + n)))
      .size;
    const aboutPhotos =
      "<h3>哪些图片能直接对照实物？</h3><p>图鉴收录 " +
      photoList.length +
      " 张图片，覆盖 " +
      imageProjects +
      " 个项目。能从画面辨认出的 " +
      imageItems +
      " 条物品记录可在物品名称旁直接看图。同一套组的合照可以对应多件物品。品牌手册、海报和报道中的图片均注明出处；仅能确认活动场景或主视觉时标为“项目配图”。</p>";
    const coverage = period ? `当前可查看的 ${esc(period)} 年档案涵盖 ` : "当前可查看的档案涵盖 ";
    const checkedThrough = catalog.checkedThrough
      ? `<p>资料核对截至 ${esc(catalog.checkedThrough)}。收录依据来自案例库及可回查的公开资料。</p>`
      : "";
    showDialog(
      "收录说明",
      aboutPhotos +
        "<h3>这份档案覆盖到哪里？</h3><p>" +
        coverage +
        stats.brands +
        " 个茶饮品牌、" +
        stats.coveredCases +
        " 个有具名周边或活动物料的项目，共整理 " +
        stats.rows +
        " 条记录、" +
        stats.forms +
        " 个细分品类。</p>" +
        checkedThrough +
        "<h3>如何理解一条记录？</h3><p>同一项目的一件具名物品或一个具名套组占一条。若来源只写“镭射票（13款）”，清单保留为一条并注明款数。套组内有名称和依据的组件也可单独索引，领取时需看“获得方式”。同款在不同项目出现，各自留档。</p><p>" +
        esc(counts) +
        "。杯套、纸袋等随饮包材，以及门店陈列、数字权益，可以通过“物料性质”单独筛选。</p><h3>日期、对象和条件怎样读？</h3><p>案例卡上的日期来自原项目。单件物品的开售或领取日期可能不同，来源有说明时可在该物品的条件或备注中查看。只显示年月时，项目的具体日期待核。作品角色、自有 IP、合作品牌、人物和文化项目都保留各自的类型，联合署名按原记录展示。购买、领取或投放渠道只填写能落到本品的公开信息，计划和预售按原文表述。</p><p>本档案统计有证据的物品记录。销量、售罄、成本与消费者偏好需要另取证据。</p><h3>从哪里开始查？</h3><p>已定 IP，可从对象页查看其项目及物品；已定物品，可从品类页反查做过的品牌和 IP。“导出当前结果”包含所选对象或品类在当前筛选下的所有页。</p>",
    );
  });
  on(el("close"), "click", () => el("dialog").close());
  on(el("dialog"), "click", (e) => {
    if (e.target !== el("dialog")) return;
    const b = el("dialog").getBoundingClientRect();
    if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom)
      el("dialog").close();
  });
  tabs.forEach((b, i) => {
    b.id = "tab-" + b.dataset.mode;
    b.setAttribute("aria-controls", "output");
    on(b, "click", () => changeMode(b.dataset.mode));
    on(b, "keydown", (e) => {
      const k = e.key;
      const target =
        k === "ArrowRight"
          ? (i + 1) % tabs.length
          : k === "ArrowLeft"
            ? (i + tabs.length - 1) % tabs.length
            : k === "Home"
              ? 0
              : k === "End"
                ? tabs.length - 1
                : null;
      if (target !== null) {
        e.preventDefault();
        tabs[target].focus();
        tabs[target].click();
      }
    });
  });
  on(el("hasPhoto"), "change", () => {
    state.page = 1;
    render();
  });
  let queryTimer = null;
  on(el("query"), "input", () => {
    if (queryTimer) window.clearTimeout(queryTimer);
    queryTimer = window.setTimeout(() => {
      state.page = 1;
      render();
    }, 150);
  });
  on(el("reset"), "click", reset);
  on(el("indexList"), "click", (e) => {
    const b = e.target.closest("[data-group]");
    if (!b) return;
    state.picks[state.mode] = groups[Number(b.dataset.group)].key;
    state.page = 1;
    render();
    el("indexList").querySelector(".chosen")?.focus({ preventScroll: true });
  });
  on(el("mobilePick"), "change", (e) => {
    state.picks[state.mode] = groups[Number(e.target.value)].key;
    state.page = 1;
    render();
  });
  on(el("output"), "click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.proof) showProof(records.get(b.dataset.proof));
    else if (b.hasAttribute("data-export")) download();
    else if (b.hasAttribute("data-reset")) reset();
    else if (b.dataset.form) pointTo("form", b.dataset.form);
    else if (b.dataset.related) pointTo("entity", b.dataset.related);
    else if (b.dataset.page) {
      state.page += Number(b.dataset.page);
      render();
      el("output").scrollIntoView({ block: "start" });
      const heading = el("output").querySelector("h2");
      if (heading) {
        heading.setAttribute("tabindex", "-1");
        heading.focus({ preventScroll: true });
      }
    }
  });
  render();

  return () => {
    controllers.abort();
    for (const name of ["photoDialog", "dialog"]) {
      const dialog = el(name);
      if (dialog?.open) dialog.close();
    }
  };
}
