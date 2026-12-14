// The drill page belongs to the current report, including temporary uploads.
const drilldown = (() => {
    const el = id => document.getElementById(id);
    const pageSize = 50;
    let records = [], matches = [], page = 0, title = "";
    let pivot = false, measure = 0, order = {}, fields = [], timer, revision = 0;

    function pivotRequest() {
        return {rows:matches,key:measure,order,dims:detailTools.state().dims};
    }
    function payload() {
        if(pivot)return JSON.stringify(pivotRequest());
        const cols=detailTools.state().columns;
        if(cols.length===fields.length && cols.every((i,j)=>i===j))return JSON.stringify(matches);
        return JSON.stringify({sheets:[{name:"预占明细",fields:cols.map(i=>fields[i]),rows:matches.map(r=>cols.map(i=>r[i]))}]});
    }

    function linkCell(cell, path) {
        const button=document.createElement("button");
        button.textContent=cell.textContent;
        button.title="查看明细 · "+(path.join(" / ") || "全部匹配记录");
        button.onclick=()=>{
            const term=el("findRow").value;
            const tools=detailTools.state();
            history.replaceState({...history.state, restorePivot:true, term, tools,
                scroll:el("detailScroll").scrollTop}, "");
            history.pushState({path,term,tools,fromBoard:history.state?.drill}, "");
            route();
        };
        cell.replaceChildren(button);
    }

    function filterRows(rows, query) {
        const term=query.trim().toLowerCase();
        return term ? rows.filter(row=>row.some(v=>v.toLowerCase().includes(term))) : rows;
    }

    async function showPivot(version) {
        try {
            const response = await fetch("/pivot.json", {
                method:"POST", headers:{"Content-Type":"application/json"}, body:payload()
            });
            if (!response.ok) throw Error();
            const data = await response.json();
            if (version !== revision) return;
            const depth=data.fields.length-1;
            el("detailHead").replaceChildren(tableRow(data.fields,"th"));
            const rows = data.rows.map(values=>tableRow(values,"td"));
            rows.forEach((row,i)=>{
                Array.from(row.cells).forEach((cell,col)=>
                    linkCell(cell,data.rows[i].slice(0,Math.min(col+1,depth))));
            });
            // Merge services within their parent generation only.
            for (let col=depth-2;col>=0;col--) {
                for (let start=0; start<rows.length;) {
                    let end=start+1;
                    while (end<rows.length && data.rows[start].slice(0,col+1).every((v,i)=>data.rows[end][i]===v)) {
                        rows[end++].cells[col].remove();
                    }
                    rows[start].cells[col].rowSpan=end-start;
                    start=end;
                }
            }
            el("detailBody").replaceChildren(...rows);
            const total = tableRow(["总计（去重）",data.total],"td");
            if (rows.length) for (const cell of total.cells) linkCell(cell,[]);
            total.cells[0].colSpan=depth;
            el("detailFoot").replaceChildren(total);
            el("detailPageNumber").textContent = "共 "+rows.length+" 组 · 同一"+(measure?"预占 ID":"SN")+"跨组只计入总计一次";
            el("exportRows").disabled = !rows.length;
            el("emptyRows").hidden = !!rows.length;
            if (history.state?.restorePivot) el("detailScroll").scrollTop=history.state.scroll;
        } catch {
            if (version===revision) el("detailPageNumber").textContent="透视加载失败，请切换视图重试";
        }
    }

    function tableRow(values, tag) {
        const tr = document.createElement("tr");
        for (const value of values) {
            const cell = document.createElement(tag);
            cell.textContent = value;
            tr.append(cell);
        }
        return tr;
    }
    function display() {
        const pages = Math.max(1, Math.ceil(matches.length / pageSize));
        const start = page * pageSize;
        el("detailHead").replaceChildren();
        detailTools.rawTable(matches.slice(start,start+pageSize),showOrder);
        el("detailScroll").scrollTop = 0;
        el("detailPageNumber").textContent = (page+1)+" / "+pages+" 页";
        el("prevRows").disabled = page===0;
        el("nextRows").disabled = page+1>=pages;
        el("emptyRows").hidden = matches.length>0;
    }
    function search() {
        clearTimeout(timer);
        const version = ++revision;
        const term = el("findRow").value.trim().toLowerCase();
        matches = detailTools.ordered(detailTools.filter(filterRows(records,term)));
        el("bundle").disabled=!matches.length;
        el("conditionText").textContent=Object.entries(detailTools.state().conditions).map(([i,v])=>fields[i]+" · "+v.join("、")).join("　");
        el("conditionText").textContent+="　"+detailTools.sync(matches);
        const counts = [0,1].map(i=>new Set(matches.map(row=>row[i])).size);
        el("matchCount").textContent = counts[0]+" 台　"+counts[1]+" 单　"+matches.length+" 条记录";
        el("exportRows").disabled = pivot || !matches.length;
        el("exportMessage").textContent = "";
        page = 0;
        el("detailFoot").replaceChildren();
        el("detailScroll").scrollTop=0;
        if (pivot) {
            el("detailHead").replaceChildren();
            el("detailBody").replaceChildren();
            el("emptyRows").hidden=true;
            el("detailPageNumber").textContent="正在汇总…";
            timer=setTimeout(()=>showPivot(version),term ? 180 : 0);
        } else {
            display();
        }
    }
    function setView(value) {
        pivot=value;
        detailTools.setMode(pivot);
        el("rawView").classList.toggle("primary",!pivot);
        el("pivotView").classList.toggle("primary",pivot);
        el("detailScroll").classList.toggle("pivot",pivot);
        el("pivotHint").hidden=!pivot;
        el("prevRows").hidden=el("nextRows").hidden=pivot;
        el("exportRows").textContent=pivot?"导出透视 Excel":"导出明细 Excel";
        el("detailScroll").scrollLeft=0;
        search();
    }
    function route(keepView=false) {
        const code = location.hash.startsWith("#detail/") ? decodeURIComponent(location.hash.slice(8)) : "";
        const data = code && JSON.parse(el("drillData").content.textContent);
        const group = data && Object.hasOwn(data.groups,code) && data.groups[code];
        document.body.classList.toggle("drilling", Boolean(group));
        el("detailPage").hidden = !group;
        if(group)appNav.detail();
        if (!group) {
            clearTimeout(timer);
            revision++;
            return;
        }
        const [name, key, indices] = group;
        fields=data.fields;
        measure=key;
        order=data.orders[code] || {};
        const picker=el("detailGroup");
        picker.replaceChildren();
        for (const [id,[label]] of Object.entries(data.groups)) {
            if (id===code || id==="all-records" || id.startsWith("stock-") || id.startsWith("biz-") || !id.includes("-"))
                picker.add(new Option(label,id,false,id===code));
        }
        records = indices.map(i=>data.rows[i]);
        title = name;
        const state=history.state || {};
        const child=Array.isArray(state.path);
        el("backBoard").textContent=child?"← 返回完整透视":state.originView?"← 返回"+state.originView:"← 返回看板";
        el("detailGroup").hidden=el("pivotView").hidden=el("rawView").hidden=child;
        el("viewOptions").hidden=child;
        const crumbs=el("crumbs");
        crumbs.replaceChildren();
        if (child) {
            const options=state.tools||{dims:[7,8,9],conditions:{}};
            const cloudByRow=new Map(indices.map(i=>[data.rows[i],data.clouds[i]]));
            records=detailTools.filter(filterRows(records,state.term),options.conditions,options.advanced||{}).filter(row=>
                state.path.every((value,i)=>{
                    const col=options.dims[i];
                    return value===((col===10?cloudByRow.get(row):row[col]) || "未填写");
                }));
            title+=" / "+(state.path.join(" / ") || "总计");
            const links=["看板",name,...state.path];
            links.forEach((label,i)=>{
                const b=document.createElement("button");
                b.className="textLink";b.textContent=label;
                b.onclick=()=>{
                    if(i===0){
                        if(state.fromBoard)history.go(-2);
                        else location.href=location.pathname+location.search;
                    }else if(i===1)history.back();
                    else{history.replaceState({...state,path:state.path.slice(0,i-1)},"");route();}
                };
                crumbs.append(b," › ");
            });
            crumbs.append("明细");
        }
        detailTools.reset(fields,records,search,child?{}:state.tools);
        const count = new Set(records.map(row=>row[key])).size;
        el("detailTitle").textContent = title+" · "+count+(key ? " 单" : " 台");
        el("detailScope").textContent = data.period+"　"+data.scope+
            (child && state.term.trim()?"　透视搜索："+state.term:"");
        el("findRow").value = state.restorePivot ? state.term : "";
        setView(!child && (state.restorePivot || (keepView===true && pivot)));
        window.scrollTo(0,0);
    }
    function clearRestore() {
        if (history.state?.restorePivot) history.replaceState({drill:history.state.drill,originView:history.state.originView},"");
    }
    el("findRow").oninput = ()=>{ clearRestore(); search(); };
    el("rawView").onclick=()=>{ clearRestore(); setView(false); };
    el("pivotView").onclick=()=>setView(true);
    el("detailGroup").onchange=event=>{
        clearRestore();
        history.replaceState(history.state,"","#detail/"+encodeURIComponent(event.target.value));
        route(true);
    };
    el("prevRows").onclick = () => { page--; display(); };
    el("nextRows").onclick = () => { page++; display(); };
    el("backBoard").onclick = () => {
        if (history.state?.drill || history.state?.path) history.back();
        else {
            history.replaceState(null,"",location.pathname+location.search);
            route();
        }
    };
    window.addEventListener("popstate",()=>{
        route();
        if(history.state?.returnView && !location.hash){
            const name=history.state.returnView;
            history.replaceState(null,"");
            showOperations(name);
        }
    });
    function showOrder(id){
        const data=JSON.parse(el("drillData").content.textContent);
        const rows=data.rows.concat(data.related).filter(row=>row[1]===id);
        el("orderName").textContent=id+" · 全工作簿 "+new Set(rows.map(r=>r[0])).size+" 台（含筛选范围外记录）";
        const table=document.createElement("table");
        table.createTHead().append(tableRow(fields,"th"));
        const body=table.createTBody();
        for(const r of rows)body.append(tableRow(r,"td"));
        el("orderRows").replaceChildren(table);
        el("orderDownload").onclick=()=>downloadExcel("预占单-"+id,rows).catch(e=>alert(e.message));
        el("orderDialog").showModal();
    }
    el("bundle").onclick=()=>downloadExcel("预占分析",{...pivotRequest(),bundle:true,title,scope:el("detailScope").textContent})
        .catch(e=>el("exportMessage").textContent=e.message);
    el("exportRows").onclick = async () => {
        const link = document.createElement("a");
        link.download = title.replace(/[\\/:*?"<>|]/g,"-").slice(0,100)+(pivot?"-透视.xlsx":"-明细.xlsx");
        const version=revision;
        const size = matches.length;
        el("exportMessage").textContent = "正在导出…";
        el("exportRows").disabled = true;
        try {
            const response = await fetch("/export.xlsx",{
                method:"POST", headers:{"Content-Type":"application/json"}, body:payload()
            });
            if (!response.ok) throw Error("导出失败，请缩小筛选范围后重试");
            link.href = URL.createObjectURL(await response.blob());
            link.click();
            setTimeout(()=>URL.revokeObjectURL(link.href),60000);
            if (version===revision) el("exportMessage").textContent = pivot?"已导出透视表":"已导出 "+size+" 条记录";
        } catch (error) {
            if (version===revision) el("exportMessage").textContent = error.message;
        } finally {
            if (version===revision) el("exportRows").disabled = !matches.length;
        }
    };
    return {route, open(code,originView) {

        history.pushState({drill:true,originView}, "", "#detail/"+encodeURIComponent(code));
        route();
    }};
})();
