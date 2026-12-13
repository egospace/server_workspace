"use strict";
const $ = id => document.getElementById(id);
const frame = $("canvas");
const report = $("report");
const storageKey = "reservation-layout-v1";
const historyStack = [];
let layout = {};
let selected = "heading";
let items = [];
let svg;
let outline;
let handle;
let dataset = null;
let sequence = 0;
let busy = false;
try {
    layout = JSON.parse(localStorage.getItem(storageKey)) || {};
} catch {
    $("saved").textContent = "浏览器存储不可用，本次编辑仅在当前页面生效。";
}

function tab(id) {
    $("design").hidden = id !== "design";
    report.hidden = $("importer").hidden = id !== "report";
    document.querySelectorAll("nav button").forEach(button => {
        button.classList.toggle("active", button.dataset.tab === id);
    });
}
document.querySelectorAll("nav button").forEach(button => {
    button.onclick = () => tab(button.dataset.tab);
});

function remember() {
    historyStack.push(JSON.stringify(layout));
    if (historyStack.length > 50) historyStack.shift();
}
function save() {
    $("undo").disabled = !historyStack.length;
    try {
        localStorage.setItem(storageKey, JSON.stringify(layout));
    } catch {
        $("saved").textContent = "无法保存到浏览器，请在关闭页面前导出。";
    }
}
function current() {
    return items.find(item => item.key === selected);
}
function tableSettings() {
    const options = {};
    if (layout.cloudOrder) options.__sort = layout.cloudOrder;
    for (const [key, state] of Object.entries(layout)) {
        if (key.startsWith("cloud-") && state.table) options[key.slice(6)] = state.table;
    }
    return JSON.stringify(options);
}
function sortable(list, value, content) {
    const row = document.createElement("div");
    row.className = "sortable";
    row.dataset.value = value;
    row.draggable = true;
    row.append(content);
    function moved() {
        list.dataset.changed = "yes";
        row.scrollIntoView({block:"nearest"});
    }
    for (const up of [true,false]) {
        const button = document.createElement("button");
        button.textContent = up ? "↑" : "↓";
        button.title = (up ? "上移 " : "下移 ")+value;
        button.onclick = () => {
            const other = up ? row.previousElementSibling : row.nextElementSibling;
            if (!other) return;
            if (up) other.before(row);
            else other.after(row);
            moved();
        };
        row.append(button);
    }
    row.ondragstart = event => {
        event.dataTransfer.setData("text/plain", value);
        row.classList.add("dragging");
    };
    row.ondragover = event => {
        if (!list.querySelector(".dragging")) return;
        event.preventDefault();
        row.classList.add("over");
    };
    row.ondragleave = () => row.classList.remove("over");
    row.ondrop = event => {
        event.preventDefault();
        const dragged = list.querySelector(".dragging");
        row.classList.remove("over");
        if (!dragged || dragged===row) return;
        if (dragged.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING) row.after(dragged);
        else row.before(dragged);
        moved();
    };
    row.ondragend = () => {
        row.classList.remove("dragging");
        list.querySelectorAll(".over").forEach(el=>el.classList.remove("over"));
    };
    list.append(row);
}
function orderedValues(list) {
    return [...list.children].map(row=>row.dataset.value);
}
function showCloudOrder() {
    const list = $("cloudList");
    list.replaceChildren();
    const target = $("orderTarget").value;
    for (const value of JSON.parse($("vector").dataset[target])) {
        const text = document.createElement("span");
        text.textContent = value;
        sortable(list,value,text);
    }
}
function applyCloudOrder(reset) {
    remember();
    const target = $("orderTarget").value;
    const order = layout.cloudOrder ||= {};
    if (reset) delete order[target];
    else order[target] = orderedValues($("cloudList"));
    if (!Object.keys(order).length) delete layout.cloudOrder;
    if (target==="stock") {
        for (const [key,state] of Object.entries(layout)) {
            if (key.startsWith("cloud-")) delete state.x;
        }
    }
    save();
    refresh();
}
$("orderTarget").onchange = showCloudOrder;
$("applyOrder").onclick = () => applyCloudOrder(false);
$("defaultOrder").onclick = () => applyCloudOrder(true);
function showChoices(options, include, order) {
    const choices = $("choices");
    choices.replaceChildren();
    for (const [index, name] of ["代次", "服务", "Flavor"].entries()) {
        const details = document.createElement("details");
        details.dataset.field = name;
        const summary = document.createElement("summary");
        const list = document.createElement("div");
        list.className = "list";
        function count() {
            const n = list.querySelectorAll("input:checked").length;
            summary.textContent = name+"　"+n+" / "+options[index].length;
        }
        details.append(summary);
        for (const action of ["全选","清空"]) {
            const button = document.createElement("button");
            button.textContent = action;
            button.onclick = () => {
                for (const input of list.querySelectorAll("input")) input.checked = action==="全选";
                count();
            };
            details.append(button);
        }
        const checked = new Set(include?.[name] ?? options[index]);
        const ranks = new Map((order?.[name] || []).map((value,i)=>[value,i]));
        options[index].sort((a,b)=>(ranks.get(a)??Infinity)-(ranks.get(b)??Infinity));
        for (const value of options[index]) {
            const label = document.createElement("label");
            const input = document.createElement("input");
            input.type = "checkbox";
            input.value = value;
            input.checked = checked.has(value);
            label.append(input,value);
            sortable(list,value,label);
        }
        list.onchange = count;
        count();
        details.append(list);
        choices.append(details);
    }
}
function checkedChoices() {
    const include = {};
    for (const field of $("choices").querySelectorAll("details")) {
        const values = [...field.querySelectorAll("input:checked")].map(input=>input.value);
        if (values.length < field.querySelectorAll("input").length) include[field.dataset.field] = values;
    }
    return include;
}
$("applyChoices").onclick = () => {
    const order = {...layout[selected]?.table?.order};
    for (const field of $("choices").querySelectorAll("details")) {
        const list = field.querySelector(".list");
        if (list.dataset.changed) {
            order[field.dataset.field] = orderedValues(list);
            $("sort").value = "group";
        }
    }
    configureTable(0, checkedChoices(), order);
};
function showTableControls() {
    const picker = $("chooseCloud");
    picker.replaceChildren(new Option("选择要设置的云业务", ""));
    for (const item of items) {
        if (item.node.dataset.depth) picker.add(new Option(item.node.dataset.name, item.key));
    }
    const data = current()?.node.dataset;
    $("groupOptions").hidden = !data?.depth;
    if (!data?.depth) return;
    picker.value = selected;
    const settings = layout[selected]?.table || {};
    showChoices(JSON.parse(data.options), settings.include, settings.order);
    $("depth").value = settings.depth ?? 0;
    $("limit").value = settings.limit ?? 10;
    $("sort").value = settings.sort || "group";
    $("prevPage").disabled = data.page === "1";
    $("nextPage").disabled = data.page === data.pages;
    $("pageNumber").textContent = data.page + " / " + data.pages + " 页";
    const level = ["", "代次", "服务", "Flavor"][data.depth];
    $("groupStatus").textContent = "共 "+data.full+" 组明细，当前展示到 "+level+"，共 "+data.count+" 组。";
}
$("chooseCloud").onchange = event => choose(items.find(item => item.key===event.target.value));
function configureTable(offset, include = layout[selected]?.table?.include, order = layout[selected]?.table?.order) {
    const item = current();
    if (!item?.node.dataset.depth) return;
    const limit = Math.max(1, Math.min(10, Math.floor($("limit").valueAsNumber || 10)));
    const page = offset ? Number(item.node.dataset.page)+offset : 1;
    const table = {depth:Number($("depth").value), limit, sort:$("sort").value, page, include, order};
    change(item, {table});
    refresh();
}
for (const id of ["depth","limit","sort"]) $(id).onchange = () => configureTable(0);
$("prevPage").onclick = () => configureTable(-1);
$("nextPage").onclick = () => configureTable(1);
function bounds(item) {
    const state = layout[item.key] || {};
    const scale = Math.max(.25, Math.min(state.scale ?? 1, 3, 1920/item.w, 1080/item.h));
    const x = Math.min(Math.max(0, state.x ?? item.x), 1920-item.w*scale);
    const y = Math.min(Math.max(0, state.y ?? item.y), 1080-item.h*scale);
    return {x, y, scale};
}
function apply(item) {
    const state = layout[item.key] || {};
    const {x,y,scale} = bounds(item);
    item.node.setAttribute("transform", "translate("+x+" "+y+") scale("+scale+") translate("+(-item.x)+" "+(-item.y)+")");
    item.node.style.display = state.hidden ? "none" : "";
    const title = item.title;
    title.textContent = state.title || item.original;
    title.removeAttribute("textLength");
    if (!state.hidden && Number(title.dataset.width) && title.getComputedTextLength() > Number(title.dataset.width)) {
        title.setAttribute("textLength", title.dataset.width);
        title.setAttribute("lengthAdjust", "spacingAndGlyphs");
    }
}
function positionControls() {
    const item = current();
    const show = item && !layout[item.key]?.hidden && !document.fullscreenElement;
    $("properties").hidden = !item;
    if (!svg) return;
    outline.style.display = handle.style.display = show ? "" : "none";
    if (!item) return;
    const {x,y,scale} = bounds(item);
    $("left").value = Math.round(x);
    $("top").value = Math.round(y);
    $("zoom").value = Math.round(scale*100);
    outline.setAttribute("x", x);
    outline.setAttribute("y", y);
    outline.setAttribute("width", item.w*scale);
    outline.setAttribute("height", item.h*scale);
    handle.setAttribute("cx", x+item.w*scale-8);
    handle.setAttribute("cy", y+item.h*scale-8);
}
function update() {
    showTableControls();
    $("layers").replaceChildren();
    $("undo").disabled = !historyStack.length;
    if (!svg) {
        $("properties").hidden = true;
        return;
    }
    const ordered = [...items].sort((a,b) => (layout[a.key]?.z || 0)-(layout[b.key]?.z || 0));
    for (const item of ordered) {
        svg.insertBefore(item.node, outline);
        apply(item);
    }
    for (const item of items) {
        const row = document.createElement("div");
        row.classList.toggle("selected", item.key === selected);
        const check = document.createElement("input");
        check.type = "checkbox";
        check.checked = !layout[item.key]?.hidden;
        check.setAttribute("aria-label", "显示"+item.node.dataset.name);
        check.onchange = () => change(item, {hidden:!check.checked});
        const button = document.createElement("button");
        button.textContent = layout[item.key]?.title || item.node.dataset.name;
        button.onclick = () => choose(item);
        row.append(check,button);
        $("layers").append(row);
    }
    if (current()) $("title").value = layout[selected]?.title || current().original;
    positionControls();
}
function choose(item) {
    selected = item?.key || "";
    if (item) tab("design");
    update();
}
function change(item, patch) {
    if (!item) return;
    remember();
    layout[item.key] = {...layout[item.key], ...patch};
    update();
    save();
}
$("title").onchange = event => change(current(), {title:event.target.value.trim()});
for (const [id,prop] of [["left","x"],["top","y"],["zoom","scale"]]) {
    $(id).onchange = event => {
        const value = event.target.valueAsNumber;
        if (Number.isFinite(value)) change(current(), {[prop]:id==="zoom"?value/100:value});
    };
}
$("front").onclick = () => change(current(), {z:Date.now()});
$("undo").onclick = () => {
    if (!historyStack.length) return;
    const previous = tableSettings();
    layout = JSON.parse(historyStack.pop());
    update();
    save();
    if (previous!==tableSettings()) refresh();
};
$("resetItem").onclick = () => {
    const reload = layout[selected]?.table;
    remember();
    delete layout[selected];
    update();
    save();
    if (reload) refresh();
};
$("restore").onclick = () => {
    const previous = tableSettings();
    remember();
    layout = {};
    update();
    save();
    if (previous!==tableSettings()) refresh();
};
function enableDrag() {
    let drag;
    function point(event) {
        return new DOMPoint(event.clientX,event.clientY).matrixTransform(svg.getScreenCTM().inverse());
    }
    svg.onpointerdown = event => {
        if (event.button !== 0 || document.fullscreenElement || drag) return;
        const resizing = event.target === handle;
        const item = resizing ? current() : items.find(entry => entry.node.contains(event.target));
        if (!resizing) choose(item);
        if (!item) return;
        svg.setPointerCapture(event.pointerId);
        drag = {item,resizing,origin:point(event),...bounds(item),moved:false};
    };
    svg.onpointermove = event => {
        if (!drag) return;
        const p = point(event);
        const dx = p.x-drag.origin.x;
        const dy = p.y-drag.origin.y;
        const {item,x,y,scale,resizing} = drag;
        if (!drag.moved) {
            if (Math.hypot(dx,dy)<4) return;
            remember();
            drag.moved = true;
        }
        const state = layout[item.key] ||= {};
        if (resizing) {
            const amount = (dx*item.w+dy*item.h)/(item.w**2+item.h**2);
            state.scale = Math.min(scale+amount,(1920-x)/item.w,(1080-y)/item.h);
        } else {
            state.x = Math.round(x+dx);
            state.y = Math.round(y+dy);
        }
        Object.assign(state,bounds(item));
        apply(item);
        positionControls();
    };
    svg.onlostpointercapture = () => {
        if (drag?.moved) save();
        drag = null;
    };
    svg.ondblclick = () => {
        if (current() && !document.fullscreenElement) $("title").select();
    };
}
function mount() {
    showCloudOrder();
    const doc = frame.contentDocument;
    doc.body.replaceChildren(doc.importNode($("vector").content,true));
    svg = doc.querySelector("svg");
    $("tables").replaceChildren($("records").content.cloneNode(true));
    items = [];
    if (svg) {
        items = [...svg.querySelectorAll("g[data-key]")].map(node => {
            const [x,y,w,h] = node.dataset.box.split(" ").map(Number);
            const title = node.querySelector("text");
            return {key:node.dataset.key,node,x,y,w,h,title,original:title.textContent};
        });
        function control(type,attrs) {
            const el = doc.createElementNS(svg.namespaceURI,type);
            el.setAttribute("data-control","true");
            for (const [k,v] of Object.entries(attrs)) el.setAttribute(k,v);
            svg.append(el);
            return el;
        }
        outline = control("rect",{fill:"none",stroke:"#368bff","stroke-width":3,"stroke-dasharray":"10 6","pointer-events":"none"});
        handle = control("circle",{fill:"#195bc6",stroke:"white","stroke-width":3,r:13,cursor:"nwse-resize"});
        enableDrag();
    }
    $("download").disabled = $("present").disabled = !svg;
    update();
}
frame.onload = () => {
    mount();
    const previous = new URLSearchParams(location.search).get("表格") || "{}";
    if (previous!==tableSettings()) refresh();
};
frame.srcdoc = '<!doctype html><html lang="zh"><meta charset="utf-8"><style>html,body{margin:0;height:100%;overflow:hidden;background:#edf2f8;font-family:sans-serif}svg{display:block;touch-action:none;user-select:none}g{cursor:move}p{padding:30px}</style><body></body></html>';
$("present").onclick = async () => {
    try { await $("stage").requestFullscreen(); }
    catch { $("status").textContent = "浏览器未允许全屏。"; }
};
document.addEventListener("fullscreenchange",positionControls);
$("download").onclick = async () => {
    if (!svg || busy) return;
    const copy = svg.cloneNode(true);
    copy.querySelectorAll("[data-control]").forEach(node=>node.remove());
    copy.setAttribute("width","3840");
    copy.setAttribute("height","2160");
    const source = new XMLSerializer().serializeToString(copy);
    const url = URL.createObjectURL(new Blob([source],{type:"image/svg+xml;charset=utf-8"}));
    try {
        const image = new Image();
        image.src = url;
        await image.decode();
        const canvas = document.createElement("canvas");
        canvas.width=3840;
        canvas.height=2160;
        canvas.getContext("2d").drawImage(image,0,0);
        const png = await new Promise(resolve=>canvas.toBlob(resolve,"image/png"));
        if (!png) throw Error("无法生成图片");
        const link = document.createElement("a");
        link.href = URL.createObjectURL(png);
        link.download = "服务器盘活-预占分析.png";
        link.click();
        setTimeout(()=>URL.revokeObjectURL(link.href),60000);
    } catch (error) {
        $("status").textContent = "导出失败：" + error.message;
    } finally {
        URL.revokeObjectURL(url);
    }
};
$("inspect").onclick = () => $("modal").showModal();
$("close").onclick = () => $("modal").close();
async function switchList(button) {
    $("filters").elements.namedItem("明细").value = button.textContent;
    await refresh();
    $("orders")?.scrollIntoView();
}
function filters() {
    return new URLSearchParams(new FormData($("filters")));
}
async function refresh(params=filters(),file=dataset,saveFile=false) {
    const token = ++sequence;
    busy = true;
    $("download").disabled = true;
    $("status").textContent = "正在读取数据…";
    try {
        const book = $("source").querySelector("select").value;
        const settings = tableSettings();
        if (settings !== "{}") params.set("表格",settings);
        if (!file && book) params.set("工作簿",book);
        if (saveFile) params.set("文件名",file.name);
        const headers = saveFile ? {"X-Save-Workbook":"1"} : {};
        const response = await fetch("/compare?"+params,file ? {method:"POST",body:file,headers} : {});
        const text = await response.text();
        if (token!==sequence) return;
        if (!response.ok) throw Error(text);
        report.innerHTML = file ? text : new DOMParser().parseFromString(text,"text/html").getElementById("report").innerHTML;
        dataset = saveFile ? null : file;
        mount();
        $("status").textContent = dataset ? "临时分析 · "+dataset.name : "";
        if (!dataset) {
            const next = filters();
            if (settings !== "{}") next.set("表格",settings);
            next.set("工作簿",$("source").querySelector("select").value);
            history.replaceState(null,"","/compare?"+next);
        }
    } catch (error) {
        if (token===sequence) $("status").textContent = "未更新结果 · "+error.message;
    } finally {
        if (token===sequence) {
            busy=false;
            $("download").disabled=!svg;
        }
    }
}
$("importer").onsubmit = event => {
    event.preventDefault();
    refresh(new URLSearchParams(),$("file").files[0],event.submitter?.value==="save");
};
report.onclick = event => {
    if (event.target.id==="reset") refresh(new URLSearchParams());
    if (event.target.id==="reload") refresh();
};
report.onchange = event => {
    if (event.target.closest("#source")) refresh(new URLSearchParams(),null);
    else refresh();
};
report.onsubmit = event => event.preventDefault();
