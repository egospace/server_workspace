"use strict";
const features={summary:"自动汇报摘要",alerts:"30 / 60 / 90 天预警",ages:"时长分布（替换页脚预警）"};
let snapshot, activeView="业务对比";
const periodFields=["截止日期","存量","新增","转交付","超期释放","超30天","转化率"];
const notes={
 "业务对比":"按业务分别去重，点击业务查看本期记录。上期为零时环比显示 —。红色为存量增长，绿色为减少。",
 "时长分布":"本期存量按最长有效时长分档。按单时，同一订单只计入一个区间，点击可查看该订单的本期记录。",
 "长期预警":"累计口径，各档包含更长时间的记录。仅供复核，不能直接认定为可释放资源。",
 "申请人":"按申请人分别去重。点击姓名查看本期占用，按超 30 天数量降序。",
 "预占流向":"交付转化率 = 转交付 ÷ 上期预占。上期为零时显示 —。",
 "数据校验":"平衡差额 = 上期 + 新增 − 转交付 − 超期释放 − 其他流出 − 本期。点击差额查看待核实记录。重复项按合并后的 SN 与预占 ID 组合计数。",
 "历史趋势":"曲线展示各期存量。上期快照仅提供存量，其余指标留空。按期归档后可跨工作簿比较，未归档的日期不会补零。"
};
function renderFeatures(){
    if(!svg) return;
    for(const node of svg.querySelectorAll("[data-feature]")){
        const k=node.dataset.feature;
        const visible=k==="ages"?layout.features?.ages===true:
            k==="alerts"?layout.features?.alerts!==false&&!layout.features?.ages:layout.features?.[k]!==false;
        node.style.display=visible?"":"none";
    }
    for(const input of $("features").querySelectorAll("input")) input.checked=input.value==="ages"?!!layout.features?.ages:layout.features?.[input.value]!==false;
}
function archiveKey(){
    return "reservation-trend-v1:"+snapshot.ops.demo+":"+snapshot.scope;
}
function periods(){
    const {dates,metrics}=snapshot.ops;
    const saved=new Map(snapshot.ops.context.history||JSON.parse(localStorage.getItem(archiveKey())||"[]"));
    if(dates[0]&&!saved.has(dates[0])) saved.set(dates[0],[metrics[0],null,null,null,null,null]);
    if(dates[1]) saved.set(dates[1],metrics.slice(1));
    return [...saved].sort(([a],[b])=>a.localeCompare(b)).map(([d,m])=>[d,...m]);
}
function refreshOperations(){
    snapshot=JSON.parse($("drillData").content.textContent);
    const ops=snapshot.ops;
    $("features").querySelector("input[value=alerts]").parentNode.lastChild.textContent=ops.context.thresholds.join(" / ")+" 天预警";
    $("validation").textContent="数据校验"+(ops.issues||ops.gap?" · "+ops.issues:" ✓");
    $("validation").style.color=ops.issues||ops.gap?"#b34e15":"#00796c";
    ops.views["历史趋势"]={fields:periodFields,rows:periods(),links:[]};
    if($("operations").open) showOperations(activeView);
}
function trend(rows){
    const chart=$("opTrend");
    chart.replaceChildren();
    const peak=Math.max(1,...rows.map(r=>r[1]));
    const step=Math.max(1,Math.ceil(rows.length/8));
    const pts=rows.map((r,i)=>[rows.length>1?60+840*i/(rows.length-1):480,93-68*r[1]/peak]);
    function draw(tag,attrs,label=""){
        const node=document.createElementNS("http://www.w3.org/2000/svg",tag);
        for(const [k,v] of Object.entries(attrs))node.setAttribute(k,v);
        node.textContent=label;
        chart.append(node);
    }
    draw("polyline",{points:pts.join(" "),fill:"none",stroke:"#195bc6","stroke-width":3});
    pts.forEach(([x,y],i)=>{
        draw("circle",{cx:x,cy:y,r:4,fill:"#195bc6"});
        if((rows.length-1-i)%step===0) for(const [top,v] of [[y-9,rows[i][1]],[116,rows[i][0]]])
            draw("text",{x,y:top,"text-anchor":"middle",fill:"#173452"},v);
    });
}
function showOperations(name){
    if(!snapshot)return;
    appNav.show("operations",name);
    activeView=name;
    const ops=snapshot.ops,view=ops.views[name];
    $("opSummary").textContent=snapshot.period+"　"+ops.summary+"　交付转化率 "+ops.metrics[6];
    $("opNote").textContent=snapshot.scope+" · "+ops.unit+"　"+notes[name];
    $("archive").hidden=name!=="历史趋势";
    $("savePeriod").parentNode.hidden=!!ops.context.history;
    if(name==="历史趋势" && ops.context.history)$("opNote").textContent=snapshot.scope+"　正式版本自动归档。全量展示各日存量，筛选或专项模式只比较当前两期。";
    $("savePeriod").disabled=!ops.dates[1];
    if(!$("archive").hidden)trend(view.rows);
    $("opStatus").textContent="";
    $("opTabs").replaceChildren();
    for(const label of Object.keys(ops.views)){
        const b=document.createElement("button");
        b.textContent=label;
        b.classList.toggle("active",name===label);
        b.onclick=()=>showOperations(label);
        $("opTabs").append(b);
    }
    const t=document.createElement("table");
    const h=t.createTHead().insertRow(),body=t.createTBody();
    for(const field of view.fields){
        const th=document.createElement("th");
        th.textContent=field;h.append(th);
    }
    view.rows.forEach((line,i)=>{
        const tr=body.insertRow();
        line.forEach((v,j)=>{
            const td=tr.insertCell();
            td.textContent=v??"—";
            const code=view.links[i];
            const target=j===0?code:ops.cellLinks[code]?.[j] || (j===1&&!ops.cellLinks[code]?code:null);
            if(target){
                const b=document.createElement("button");
                b.textContent=v;b.className="textLink";
                b.onclick=()=>{$("operations").close();drilldown.open(target,name);};
                td.replaceChildren(b);
            }
            if(name==="业务对比"&&[3,4].includes(j)&&line[3])td.className=line[3]>0?"increase":"decrease";
        });
    });
    $("opTable").replaceChildren(t);
    if(!view.rows.length)$("opStatus").textContent="当前范围没有可展示的数据";
    if(!$("operations").open)$("operations").show();
}
async function downloadExcel(name,payload){
    const response=await fetch("/export.xlsx",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload)});
    if(!response.ok)throw Error("导出失败，请缩小数据范围后重试");
    saveBlob(name+".xlsx",await response.blob());
}
function saveBlob(name,blob){
    const link=document.createElement("a");
    link.href=URL.createObjectURL(blob);link.download=name;link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),60000);
}
function exportOperations(all){
    const {ops,rows,fields,scope,period,groups}=snapshot;
    const sheets=[{name:"汇总",fields:["项目","内容"],rows:[["统计期间",period],["口径",scope],["摘要",ops.summary],["交付转化率",ops.metrics[6]],["平衡差额",ops.gap],...Object.entries(notes)]}];
    for(const [name,v] of Object.entries(ops.views)){
        if(all||name===activeView)sheets.push({name,fields:v.fields,rows:v.rows});
    }
    if(all||activeView==="数据校验"){
        const issues=[];
        ops.views["数据校验"].links.forEach((code,j)=>{
            if(code.startsWith("check-"))for(const i of groups[code][2])issues.push([ops.views["数据校验"].rows[j][0],...rows[i]]);
        });
        sheets.push({name:"异常明细",fields:["检查项",...fields],rows:issues});
    }
    if(all){
        const orders=new Map();
        for(const row of rows){
            if(!orders.has(row[1]))orders.set(row[1],new Set());
            orders.get(row[1]).add(row[0]);
        }
        sheets.push({name:"预占单清单",fields:["预占 ID","涉及台数"],rows:[...orders].map(([id,set])=>[id,set.size])});
        sheets.push({name:"明细",fields,rows});
    }
    downloadExcel(all?"服务器盘活运营报告":activeView,{sheets}).catch(e=>$( $("operations").open?"opStatus":"status").textContent=e.message);
}
function setupOperations(){
    for(const [key,label] of Object.entries(features)){
        const l=document.createElement("label"),input=document.createElement("input");
        input.type="checkbox";input.value=key;
        input.onchange=()=>{
            remember();layout.features={...layout.features,[key]:input.checked};
            if(input.checked && (key==="ages"||key==="alerts"))layout.features[key==="ages"?"alerts":"ages"]=false;
            update();save();
        };
        l.append(input,label);$("features").append(l);
    }

    $("compareExcel").onclick=()=>downloadExcel("两期对比",{sheets:snapshot.comparison}).catch(e=>alert(e.message));
    $("validation").onclick=()=>showOperations("数据校验");
    $("opClose").onclick=appNav.home;
    $("opExport").onclick=()=>exportOperations(false);
    $("opAll").onclick=()=>exportOperations(true);
    $("savePeriod").onclick=()=>{
        const {dates,metrics}=snapshot.ops;
        const saved=new Map(JSON.parse(localStorage.getItem(archiveKey())||"[]"));
        saved.set(dates[1],metrics.slice(1));
        localStorage.setItem(archiveKey(),JSON.stringify([...saved]));
        refreshOperations();
        $("opStatus").textContent="已归档 "+dates[1];
    };
    const key="reservation-templates-v1";
    const templates=new Map(JSON.parse(localStorage.getItem(key)||"[]"));
    const presets=new Map([["领导汇报版",{}],["日常运营版",{features:{ages:true,alerts:false}}],
        ["长期预占专项版",{}],["公有云专项版",{}]].map(([name,layout])=>[name,{name,layout,version:1,
        filters:{"专项":name==="公有云专项版"?"公有云（国内及海外）":name==="长期预占专项版"?"预占时长超过30天":"全部"}}]));
    function selectedTemplate(){
        const name=$("templateList").value;
        return templates.get(name)||presets.get(name);
    }
    function list(name){
        $("templateList").replaceChildren(...[...new Set([...presets.keys(),...templates.keys()])].map(n=>new Option(n,n,false,n===name)));
    }
    list();
    function storeTemplate(t){
        if(t.version!==1||typeof t.name!=="string"||!t.name.trim()||!t.layout||typeof t.layout!=="object"||!t.filters)throw Error("模板格式不正确");
        if(templates.has(t.name)&&!confirm("更新已有模板「"+t.name+"」？"))return;
        templates.set(t.name,t);localStorage.setItem(key,JSON.stringify([...templates]));list(t.name);
        $("status").textContent="已保存模板 "+t.name;
    }
    $("saveTemplate").onclick=()=>{
        const name=$("templateName").value.trim();
        if(!name){$("status").textContent="请填写模板名称";return;}
        storeTemplate({version:1,name,layout:structuredClone(layout),filters:Object.fromEntries(filters())});
    };
    $("loadTemplate").onclick=async()=>{
        const t=selectedTemplate();
        if(!t)return;
        const before=layout;
        try{
            remember();layout=structuredClone(t.layout);
            const params=filters();
            for(const k of [...params.keys()])if(k in t.filters)params.set(k,t.filters[k]);else params.delete(k);
            if(!await refresh(params))throw Error("模板配置无效，请检查适用数据");
            save();
        }catch(e){layout=before;await refresh();$("status").textContent=e.message;}
    };
    $("defaultTemplate").onclick=()=>{$("restore").click();refresh(new URLSearchParams());};
    $("exportTemplate").onclick=()=>{
        const t=selectedTemplate();
        saveBlob(t.name+".json",new Blob([JSON.stringify(t,null,2)],{type:"application/json"}));
    };
    $("importTemplate").onchange=async e=>{
        try{storeTemplate(JSON.parse(await e.target.files[0].text()));}
        catch{$("status").textContent="无法导入，请检查 JSON 模板";}
        e.target.value="";
    };
}
