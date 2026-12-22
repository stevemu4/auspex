export function merchTemplate(fullDownload: boolean, styles: Record<string, string>) {
  return `<main id="workspace" class="ax-main ${styles.main} workspace">
  <div class="ax-head ${styles.head} pagehead"><div><h1>周边策划室</h1><p class="coverage"><span id="period" hidden></span><span id="metrics"></span></p></div><div class="room-actions"><a class="action packaging-link" href="/merch/packaging"><svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M5 8h14l2 13H3L5 8ZM9 10V6a3 3 0 0 1 6 0v4"/></svg>包材图鉴<span>AI</span></a><a class="action" href="/uplift?view=merch">林里周边 · 需求与 ROI</a>${fullDownload ? `<a class="action download-workbook" href="/api/merch/workbook" download="AUSPEX-周边策划清单.xlsx">下载清单</a>` : ""}<button id="about" type="button" class="ax-textbtn ${styles.textbtn}">收录说明</button></div></div>
  <section class="ax-comparePicker ${styles.comparePicker} chooser" aria-label="查看方式与筛选">
    <div class="ax-pickerHead ${styles.pickerHead}">
      <nav class="views" aria-label="查看方式" role="tablist">
        <button role="tab" class="tab" type="button" data-mode="entity" aria-selected="true">IP 与合作对象</button>
        <button role="tab" class="tab" type="button" data-mode="form" aria-selected="false">按周边品类</button>
        <button role="tab" class="tab" type="button" data-mode="all" aria-selected="false">全部周边清单</button>
        <button role="tab" class="tab" type="button" data-mode="photos" aria-selected="false">周边图鉴</button>
      </nav>
      <label class="search"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.6 15.6 4.8 4.8"/></svg><input aria-label="搜索 IP、周边、品牌或项目" type="search" id="query" placeholder="搜索 IP、物品、品牌或项目"></label>
    </div>
    <div class="filters" aria-label="筛选条件">
      <label><span>茶饮品牌</span><select id="brand" aria-label="筛选茶饮品牌"></select></label>
      <label><span>年份</span><select id="year" aria-label="筛选年份"></select></label>
      <label><span>物料性质</span><select id="kind" aria-label="筛选物料性质"></select></label>
      <label><span>对象类型</span><select id="role" aria-label="筛选合作对象类型"></select></label>
      <label><span>图片</span><select id="hasPhoto" aria-label="筛选有图记录"><option value="">全部记录</option><option value="item">有物品对照图</option><option value="case">项目有配图</option></select></label>
      <button id="reset" type="button" class="ax-textbtn ${styles.textbtn}" hidden>清除筛选</button>
    </div>
  </section>
  <div class="mobile-selector" id="mobwrap"><label for="mobilePick" id="moblabel">选择合作对象</label><select id="mobilePick"></select></div>
  <div id="viewarea" class="viewarea"><aside id="index" class="index ax-sheet ${styles.sheet}"><div class="index-head"><h2 id="indexTitle">合作对象索引</h2><span id="indexCount"></span></div><div class="index-list" id="indexList"></div><div class="index-caption">数字为关联项目数</div></aside>
    <section class="output" id="output" role="tabpanel"></section></div>
  <div class="sr" id="ann" aria-live="polite"></div><footer id="foot" class="foot"></footer>
</main>
<dialog id="dialog" class="ax-dialog ${styles.dialog}" aria-labelledby="dialogTitle"><div class="ax-dlg ${styles.dlg}"><div class="dialog-top"><h2 id="dialogTitle"></h2><button class="close" type="button" id="close" aria-label="关闭详情">关闭</button></div><div id="dialogBody"></div></div></dialog>
<dialog id="photoDialog" class="ax-dialog ${styles.dialog} photo-dialog" aria-labelledby="photoTitle"><div class="ax-dlg ${styles.dlg}"><div class="dialog-top"><h2 id="photoTitle"></h2><button type="button" class="close" id="photoClose">关闭图片</button></div><p id="photoInfo"></p><img id="photoViewer" alt=""><p id="depicted"></p><p id="photoCredit"></p><div class="original-links"><a id="photoPage" target="_blank" rel="noopener noreferrer"></a><a id="imageLink" target="_blank" rel="noopener noreferrer">查看来源原图 ↗</a></div></div></dialog>`;
}
