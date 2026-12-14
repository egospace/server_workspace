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
let editing = false;
function canEdit() {
    return editing && !document.fullscreenElement;
}
try {
    layout = JSON.parse(localStorage.getItem(storageKey)) || {};
} catch {
    $("saved").textContent = "浏览器存储不可用，本次编辑仅在当前页面生效。";
}

const aside=document.querySelector("aside");
aside.append($("displaySettings"));
function tab(id) {
    if (!editing && id!=="filters") return;
    aside.dataset.section=id;
    $("design").hidden = id !== "design";
    $("displaySettings").hidden=id!=="display";
    $("templates").hidden=id!=="templates";
    report.hidden = !["report","filters"].includes(id);
    $("importer").hidden = id !== "report";
    document.querySelectorAll("[data-tab]").forEach(button => {
        button.classList.toggle("active", button.dataset.tab === id);
    });
}
function showFilters(open) {
    document.body.classList.toggle("filtering",open);
    $("toggleFilters").setAttribute("aria-expanded",String(open));
    $("toggleFilters").lastChild.textContent=open?"收起筛选":"筛选";
    if (open) tab("filters");
}
function setEditing(value) {
    if(value && snapshot?.ops.context.role==="只读")return;
    if(value && !editing)studio.begin();
    if(!value && editing)studio.finish();
    editing=value;
    showFilters(false);
    document.body.classList.toggle("editing",value);
    $("editMode").lastChild.textContent=value?"完成编辑":"编辑";
    $("editMode").setAttribute("aria-pressed",String(value));
    $("modeLabel").textContent=value?"编辑中 · 自动保存":"只读";
    $("panelHeading").textContent=value?"看板管理":"查看选项";
    tab(value?"design":"filters");
    if (svg) update();
}
$("toggleFilters").onclick=()=>showFilters(!document.body.classList.contains("filtering"));
$("editMode").onclick=()=>setEditing(!editing);
setEditing(false);
document.querySelectorAll("[data-tab]").forEach(button => {
    button.onclick = () => tab(button.dataset.tab);
});

function remember() {
    studio.resetRedo();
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
function rootOf(item) {
    return item?.parent || item;
}
function hit(target) {
    const part=$("editLevel").value==="part" && target.closest("[data-part]");
    const node=part || target.closest("[data-key]");
    return items.find(item=>item.node===node);
}
$("editLevel").onchange=()=>{
    if ($("editLevel").value==="group") selected=rootOf(current())?.key || "";
    update();
};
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
$("chooseCloud").onchange = event => {selected=event.target.value; update();};
function configureTable(offset, include = layout[selected]?.table?.include, order = layout[selected]?.table?.order) {
    const item = current();
    if(studio.locked(item)){$("status").textContent="模块已锁定，请在布局设计中解锁。";showTableControls();return;}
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
    const parent=item.parent;
    const base=parent?bounds(parent):{x:0,y:0,scale:1};
    const left=parent?parent.x-base.x/base.scale:0;
    const top=parent?parent.y-base.y/base.scale:0;
    const width=1920/base.scale, height=1080/base.scale;
    const scale = Math.max(.25, Math.min(state.scale ?? 1, 3, width/item.w, height/item.h));
    const x = Math.min(Math.max(left, state.x ?? item.x), left+width-item.w*scale);
    const y = Math.min(Math.max(top, state.y ?? item.y), top+height-item.h*scale);
    return {x, y, scale};
}
function canvasBox(item) {
    const local=bounds(item);
    if (!item.parent) return local;
    const base=bounds(item.parent);
    return {x:base.x+(local.x-item.parent.x)*base.scale,
        y:base.y+(local.y-item.parent.y)*base.scale,scale:local.scale*base.scale};
}
function apply(item) {
    const state = layout[item.key] || {};
    const {x,y,scale} = bounds(item);
    item.node.setAttribute("transform", "translate("+x+" "+y+") scale("+scale+") translate("+(-item.x)+" "+(-item.y)+")");
    item.node.style.display = state.hidden ? "none" : "";
    if (!item.parent) return;
    const title = item.title;
    const style=item.primary ? layout[item.parent.key] || {} : state;
    title.setAttribute("fill",style.color || item.color);
    title.setAttribute("font-size",style.fontSize || item.fontSize);
    title.textContent = item.editable && style.title || item.original;
    title.removeAttribute("textLength");
    if (!state.hidden && Number(title.dataset.width) && title.getComputedTextLength() > Number(title.dataset.width)) {
        title.setAttribute("textLength", title.dataset.width);
        title.setAttribute("lengthAdjust", "spacingAndGlyphs");
    }
}
function positionControls() {
    const item = current();
    const show = canEdit() && item && !studio.locked(item) && !layout[item.key]?.hidden && !layout[rootOf(item).key]?.hidden
        && item.node.closest('[data-feature]')?.style.display!=="none";
    $("properties").hidden = !item;
    if (!svg) return;
    frame.contentDocument.body.classList.toggle("editable",canEdit());
    outline.style.display = handle.style.display = show ? "" : "none";
    if (!item) return;
    const {x,y,scale} = canvasBox(item);
    $("left").value = Math.round(x);
    $("top").value = Math.round(y);
    $("zoom").value = Math.round(bounds(item).scale*100);
    outline.setAttribute("x", x);
    outline.setAttribute("y", y);
    outline.setAttribute("width", item.w*scale);
    outline.setAttribute("height", item.h*scale);
    handle.setAttribute("cx", x+item.w*scale-8);
    handle.setAttribute("cy", y+item.h*scale-8);
}
function update() {
    studio.updateTools();
    renderFeatures();
    showTableControls();
    $("layers").replaceChildren();
    $("undo").disabled = !historyStack.length;
    if (!svg) {
        $("properties").hidden = true;
        return;
    }
    const ordered = items.filter(i=>!i.parent).sort((a,b) => (layout[a.key]?.z || 0)-(layout[b.key]?.z || 0));
    for (const item of ordered) {
        svg.insertBefore(item.node, outline);
        apply(item);
        for(const child of item.children.slice().sort((a,b)=>(layout[a.key]?.z||0)-(layout[b.key]?.z||0))){
            child.node.parentNode.append(child.node);
            apply(child);
        }
    }
    for (const item of items) {
        if(item.parent && item.parent!==rootOf(current()))continue;
        if(item.node.closest("[data-feature]")?.style.display==="none")continue;
        const row = document.createElement("div");
        row.classList.toggle("submodule",!!item.parent);
        row.classList.toggle("selected", item.key === selected);
        const check = document.createElement("input");
        check.type = "checkbox";
        check.checked = !layout[item.key]?.hidden;
        check.disabled=!!studio.locked(item);
        check.setAttribute("aria-label", "显示"+item.node.dataset.name);
        check.onchange = () => change(item, {hidden:!check.checked});
        const button = document.createElement("button");
        button.textContent = layout[item.key]?.title || item.node.dataset.name;
        button.onclick = () => {
            $("editLevel").value=item.parent?"part":"group";
            choose(item);
        };
        row.append(check,button);
        $("layers").append(row);
    }
    if (current()) {
        const item=current(),style=layout[item.primary?item.parent.key:item.key] || {};
        $("componentName").textContent=(item.parent?item.parent.node.dataset.name+" / ":"")+item.node.dataset.name;
        $("titleField").hidden=!item.editable;
        $("title").value = style.title || item.original;
        $("fontSize").value=style.fontSize || item.fontSize;
        $("fontColor").value=style.color || item.color;
    }
    positionControls();
}
function choose(item) {
    if (!canEdit()) return;
    selected = item?.key || "";
    if (item && !(aside.dataset.section==="display" && item.node.dataset.depth)) tab("design");
    update();
}
function change(item, patch) {
    if (!item || !canEdit() || studio.locked(item)) return;
    remember();
    layout[item.key] = {...layout[item.key], ...patch};
    update();
    save();
}
function styleTarget(){return current()?.primary?current().parent:current();}
$("title").onchange = event => change(styleTarget(), {title:event.target.value.trim()});
$("fontColor").onchange=e=>change(styleTarget(),{color:e.target.value});
$("fontSize").onchange=e=>change(styleTarget(),{fontSize:Math.max(12,Math.min(120,Number(e.target.value)))});
for (const [id,prop] of [["left","x"],["top","y"],["zoom","scale"]]) {
    $(id).onchange = event => {
        let value = event.target.valueAsNumber;
        const parent=current()?.parent;
        if(parent && prop!=="scale"){
            const base=bounds(parent);
            value=parent[prop]+(value-base[prop])/base.scale;
        }
        if (Number.isFinite(value)) change(current(), {[prop]:id==="zoom"?value/100:value});
    };
}
$("front").onclick = () => change(current(), {z:Date.now()});
$("undo").onclick = () => studio.replay(true);
$("resetItem").onclick = () => {
    const reload = layout[selected]?.table;
    remember();
    for(const child of current()?.children || [])delete layout[child.key];
    if(current()?.primary && layout[current().parent.key]){
        for(const prop of ["title","color","fontSize"])delete layout[current().parent.key][prop];
    }
    delete layout[selected];
    update();
    save();
    if (reload) refresh();
};
$("restore").onclick = () => {
    const previous = tableSettings();
    const copies=layout.copies;
    remember();
    layout = {};
    if(copies)mount();else update();
    save();
    if (previous!==tableSettings()) refresh();
};
function enableDrag() {
    let drag;
    let pendingClick;
    let pressedItem;
    function point(event) {
        return new DOMPoint(event.clientX,event.clientY).matrixTransform(svg.getScreenCTM().inverse());
    }
    svg.onpointerdown = event => {
        if (event.button !== 0 || drag) return;
        clearTimeout(pendingClick);
        const code = event.target.closest("[data-drill]")?.dataset.drill;
        if (!canEdit() && !code) return;
        const resizing = event.target === handle;
        const item = resizing ? current() : hit(event.target);
        pressedItem = item;
        if (!resizing && !code) choose(item);
        if (!item) return;
        svg.setPointerCapture(event.pointerId);
        drag = {item,code,resizing,origin:point(event),...bounds(item),moved:false};
    };
    svg.onpointermove = event => {
        if (!drag) return;
        const p = point(event);
        const factor=drag.item.parent?bounds(drag.item.parent).scale:1;
        const dx = (p.x-drag.origin.x)/factor;
        const dy = (p.y-drag.origin.y)/factor;
        const {item,x,y,scale,resizing} = drag;
        if (!drag.moved) {
            if (Math.hypot(dx,dy)<4) return;
            if (!canEdit() || studio.locked(item)) {
                drag.code=null;
                return;
            }
            if (drag.code) choose(item);
            remember();
            drag.moved = true;
        }
        if (!canEdit()) return;
        const state = layout[item.key] ||= {};
        if (resizing) {
            const amount = (dx*item.w+dy*item.h)/(item.w**2+item.h**2);
            const pos=canvasBox(item);
            state.scale = Math.min(scale+amount,(1920-pos.x)/factor/item.w,(1080-pos.y)/factor/item.h);
        } else {
            state.x = Math.round(x+dx);
            state.y = Math.round(y+dy);
            studio.snap(item,state);
        }
        Object.assign(state,bounds(item));
        apply(item);
        for(const child of item.children)apply(child);
        positionControls();
    };
    svg.onpointerup = () => {
        if (!drag?.code || drag.moved || busy) return;
        const {code,item} = drag;
        pendingClick = setTimeout(async () => {
            if (busy || !item.node.isConnected) return;
            if (document.fullscreenElement) await document.exitFullscreen();
            drilldown.open(code);
        }, 270);
    };
    svg.onlostpointercapture = () => {
        studio.clear();
        if (drag?.moved) save();
        drag = null;
    };
    svg.ondblclick = event => {
        clearTimeout(pendingClick);
        if (!canEdit()) return;
        const item = hit(event.target) || pressedItem;
        if (item) {
            choose(item);
            tab("design");
            $(item.editable?"title":"fontSize").select();
        }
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
        function readItem(node,parent=null) {
            const [x,y,w,h] = node.dataset.box.split(" ").map(Number);
            const title = node.querySelector("text");
            const key=parent?"part:"+parent.key+":"+node.dataset.part:node.dataset.key;
            const editable=(parent?node:node.querySelector("[data-part]")).dataset.editable==="1";
            return {key,node,x,y,w,h,title,original:title.textContent,parent,children:[],editable,
                primary:!!parent && parent.title===title,
                color:title.getAttribute("fill"),fontSize:title.getAttribute("font-size")};
        }
        function register(node){
            const item=readItem(node);
            item.children=[...node.querySelectorAll("[data-part]")].map(n=>readItem(n,item));
            items.push(item,...item.children);
        }
        svg.querySelectorAll("g[data-key]").forEach(register);
        studio.copies();
        svg.querySelectorAll('g[data-key^="copy-"]').forEach(register);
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
    drilldown.route();
    refreshOperations();
    desk.onReport();
    $("present").disabled = !svg;
    update();
}
setupOperations();
studio.initialize();
desk.initialize();
appNav.initialize();
frame.onload = () => {
    mount();
    appNav.route();
    const previous = new URLSearchParams(location.search).get("表格") || "{}";
    if (previous!==tableSettings()) refresh();
};
frame.srcdoc = '<!doctype html><html lang="zh"><meta charset="utf-8"><style>html,body{margin:0;height:100%;overflow:hidden;background:#edf2f8;font-family:sans-serif}svg{display:block;user-select:none;cursor:default}.editable svg{touch-action:none}.editable g{cursor:move}svg [data-drill]{cursor:pointer}[data-drill]:hover{text-decoration:underline}p{padding:30px}</style><body></body></html>';
$("present").onclick = async () => {
    try { await $("stage").requestFullscreen(); }
    catch { $("status").textContent = "浏览器未允许全屏。"; }
};
document.addEventListener("fullscreenchange",()=>{
    if (document.fullscreenElement && editing) setEditing(false);
    positionControls();
});
async function boardImage(width=3840) {
    if (!svg || busy) throw Error("请等看板加载完成后再导出");
    const copy = svg.cloneNode(true);
    copy.querySelectorAll("[data-control]").forEach(node=>node.remove());
    copy.setAttribute("width",width);
    copy.setAttribute("height",width*9/16);
    const source = new XMLSerializer().serializeToString(copy);
    const url = URL.createObjectURL(new Blob([source],{type:"image/svg+xml;charset=utf-8"}));
    try {
        const image = new Image();
        image.src = url;
        await image.decode();
        const canvas = document.createElement("canvas");
        canvas.width=width;
        canvas.height=width*9/16;
        canvas.getContext("2d").drawImage(image,0,0);
        const png = await new Promise(resolve=>canvas.toBlob(resolve,"image/png"));
        if (!png) throw Error("无法生成图片");
        return png;
    } finally {
        URL.revokeObjectURL(url);
    }
};
$("close").onclick = appNav.home;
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
    $("exportMenu").disabled = true;
    $("status").textContent = "正在读取数据…";
    $("errorExport").hidden=true;
    try {
        const book = $("source").querySelector("select").value;
        const settings = tableSettings();
        if (settings !== "{}") params.set("表格",settings);
        if (!file && book) params.set("工作簿",book);
        if (saveFile) params.set("文件名",file.name);
        const headers = saveFile ? {"X-Save-Workbook":"1"} : {};
        headers["X-Check-Rows"]="1";
        const response = await fetch("/compare?"+params,file ? {method:"POST",body:file,headers} : {});
        const text = await response.text();
        if (token!==sequence) return;
        if (!response.ok) {
            const result=response.headers.get("Content-Type")?.includes("application/json")
                ? JSON.parse(text):{message:text,fields:["错误"],rows:[[text]]};
            $("errorExport").hidden=false;
            $("errorExport").onclick=()=>downloadExcel("导入校验",{sheets:[{name:"导入错误",fields:result.fields,rows:result.rows}]}).catch(e=>alert(e.message));
            throw Error(result.message);
        }
        report.innerHTML = file ? text : new DOMParser().parseFromString(text,"text/html").getElementById("report").innerHTML;
        dataset = saveFile ? null : file;
        mount();
        $("status").textContent = dataset ? "临时分析 · "+dataset.name : "";
        if (!dataset) {
            const next = filters();
            if (settings !== "{}") next.set("表格",settings);
            next.set("工作簿",$("source").querySelector("select").value);
            history.replaceState(history.state,"","/compare?"+next+location.hash);
        }
        return true;
    } catch (error) {
        if (token===sequence) $("status").textContent = "未更新结果 · "+error.message;
    } finally {
        if (token===sequence) {
            busy=false;
            $("exportMenu").disabled=false;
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
