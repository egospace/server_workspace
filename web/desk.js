"use strict";
const desk=(()=>{
const el=id=>document.getElementById(id),root=el("deskContent");
let catalog,page="版本与对比",sheets=[],sequence=0,selected=new Set(),cached=null;
function node(parent,tag,text="",cls=""){
    const n=document.createElement(tag);n.textContent=text;n.className=cls;parent.append(n);return n;
}
function message(text){el("deskStatus").textContent=text;}
async function attempt(fn){
    try{return await fn();}catch(e){message(e.message);console.error(e);}
}
function button(parent,title,fn,cls=""){
    const b=node(parent,"button",title,cls);b.type="button";b.onclick=()=>attempt(fn);return b;
}
function field(parent,label,options,value,change){
    const l=node(parent,"label",label);
    const n=node(l,Array.isArray(options)?"select":options==="textarea"?"textarea":"input");
    if(Array.isArray(options))for(const v of options)n.add(Array.isArray(v)?new Option(v[1],v[0]):new Option(v,v));
    else if(options!=="textarea")n.type=options;
    if(value!==undefined)n.value=value;
    if(change)n.onchange=()=>attempt(()=>change(n.value));
    return n;
}
function notice(text,alert=false){return node(root,"div",text,"notice"+(alert?" alert":""));}
function cards(entries){
    const wrap=node(root,"div","","cards");
    for(const [name,value] of entries){
        const cell=node(wrap,"div");node(cell,"small",name);node(cell,"strong",value);
    }
    sheets.push({name:"摘要",fields:["指标","结果"],rows:entries});
}
function table(name,fields,rows,decorate,extra={}){
    const wrap=node(root,"div","","scroll"),t=node(wrap,"table"),head=t.createTHead().insertRow(),body=t.createTBody();
    fields.forEach(f=>node(head,"th",f));
    rows.forEach((r,i)=>{
        const tr=body.insertRow();
        for(const v of r)node(tr,"td",v??"—");
        if(decorate)decorate(tr,i);
    });
    if(!rows.length)node(wrap,"p","　当前范围暂无记录");
    if(name)sheets.push({name,fields,rows,...extra});
    return t;
}
function clickable(cell,fn){
    cell.classList.add("clickable");cell.tabIndex=0;
    cell.onclick=()=>attempt(fn);
    cell.onkeydown=e=>{if(e.key==="Enter")cell.click();};
}
async function api(action,data={},binary=false){
    const r=await fetch("/desk",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({...data,action})});
    if(!r.ok)throw Error((await r.json()).error||"操作失败");
    return binary?r.blob():r.json();
}
function label(v){return (v.day||"日期缺失")+" · #"+v.id+" · "+v.name;}
function panel(){return node(root,"div","","panel");}
function controls(parent=root){return node(parent,"div","","actions");}
function versionLink(key){location.href="/compare?"+new URLSearchParams({工作簿:"@"+key});}
function addSheet(spec){sheets.push(spec);}
function showRows(name,rows){
    const dlg=el("orderDialog");
    el("orderName").textContent=name+" · "+rows.length+" 条";
    el("orderDownload").textContent="导出明细 Excel";
    el("orderDownload").onclick=()=>downloadExcel(name,rows);
    const t=document.createElement("table"),h=t.createTHead().insertRow(),b=t.createTBody();
    for(const f of snapshot.fields)node(h,"th",f);
    for(const row of rows.slice(0,500)){
        const tr=b.insertRow();for(const v of row)node(tr,"td",v);
    }
    el("orderRows").replaceChildren(t);
    if(rows.length>500)node(el("orderRows"),"p","预览前 500 条，导出包含全部记录。");
    dlg.onclose=()=>{el("orderDownload").textContent="导出整单 Excel";dlg.onclose=null;};
    dlg.showModal();
}
function versions(){
    const vs=catalog.versions, admin=catalog.role==="管理员";
    const ctx=snapshot.ops.context;
    notice("当前来源 · "+ctx.source+"　"+snapshot.period+"　"+(ctx.version?"版本 #"+ctx.version:ctx.pair?"对比 "+ctx.pair.join(" → "):"示例和临时分析不会自动归档"));
    const opts=vs.filter(v=>v.day).map(v=>[v.id,label(v)]);
    const block=panel();
    node(block,"strong","指定两个截止日期 · 各取该版本的本期集合");
    const row=controls(block);
    const prev=field(row,"上期",opts,vs.find(v=>v.day && v.day<vs[0]?.day)?.id);
    const next=field(row,"本期",opts);
    button(row,"打开对比看板",()=>{
        if(!prev.value||!next.value||vs.find(v=>v.id==prev.value).day>=vs.find(v=>v.id==next.value).day)
            throw Error("请选择上期早于本期的两个版本");
        versionLink(prev.value+":"+next.value);
    },"primary").disabled=opts.length<2;
    node(block,"small","正式工作簿首次加载自动归档。同日多次修订保留独立版本，趋势取当日最后一个有效版本。跨期缺失且无明确状态的流出进入待核实。删除仅影响数据库，原 Excel 始终保留。");
    if(catalog.role!=="只读")button(row,"导入工作簿",()=>appNav.manage("report"));
    table("版本",["版本","本期时间","来源文件","记录","预占台数","待核实","入库时间","操作"],vs.map(v=>{
        const c=JSON.parse(v.checks);return [v.id,v.day,v.name,v.amount,c["本期预占"],c["待核实"],v.loaded,""];
    }),(tr,i)=>{
        const v=vs[i],cell=tr.lastChild;
        button(cell,"查看",()=>versionLink(v.id),"textLink");
        button(cell,"下载原件",async()=>saveBlob(v.name,await api("raw",{id:v.id},true)),"textLink");
        if(admin)button(cell,"删除",async()=>{
            if(!confirm("移入回收站？\n"+label(v)+"\n共 "+v.amount+" 条记录。该版退出趋势和跨期对比，原 Excel 与跟进记录保留，可从回收站恢复。"))return;
            const remaining=await api("remove",{id:v.id});
            if(ctx.version===v.id||ctx.pair?.includes(String(v.id))){
                if(remaining.length)versionLink(remaining[0].id);else location.href="/compare";
            }else await open(page);
        },"textLink");
    });
    if(admin){
        node(root,"h3","回收站 · "+catalog.trash.length+" 个版本");
        table("回收站",["版本","日期","文件","记录数","移除时间","操作人","操作"],catalog.trash.map(v=>[v.id,v.day,v.name,v.amount,v.deleted,v.by_user,""]),(tr,i)=>{
            const v=catalog.trash[i];
            button(tr.lastChild,"恢复",async()=>{await api("restore",{id:v.id});await open(page);},"textLink");
            button(tr.lastChild,"永久删除",async()=>{
                if(prompt("将永久清除数据库中的快照与原件副本，保留导入日志和磁盘文件。请输入版本号 "+v.id+" 确认")!==String(v.id))return;
                await api("purge",{id:v.id});await open(page);
            },"textLink");
        });
    }
    node(root,"h3","最近导入与版本操作");
    table("导入记录",["时间","文件","版本","结果"],catalog.imports);
}
async function history(){
    if(!cached)cached=await api("history");
    return cached;
}
const menus={"资源运营":["流转与贡献","老化热力表","连续预占","规格集中度","历史趋势","交叉透视"],"盘活管理":["盘活跟进","跟进统计"],"数据与配置":["版本与对比","导出中心","布局版本","系统设置"]};
async function open(name="版本与对比",jump=""){
    appNav.show("desk",name,followTab);
    const token=++sequence;
    page=name;message("正在加载…");
    el("deskDownload").disabled=true;
    if(!el("desk").open){el("desk").show();cached=null;}
    root.replaceChildren();el("deskMenu").replaceChildren();sheets=[];
    for(const [group,entries] of Object.entries(menus)){
        if(!entries.includes(name))continue;
        el("deskHeading").textContent=group==="资源运营"?"运营分析":group==="盘活管理"?"盘活跟进":name==="版本与对比"?"数据管理":"设置与导出";
        for(const key of entries)button(el("deskMenu"),key,()=>open(key),key===name?"active":"");
    }
    await attempt(async()=>{
        const result=await api("catalog");
        if(token!==sequence)return;
        catalog=result;
        message("");
        node(root,"h2",name);
        if(name==="版本与对比"){cached=null;versions();}
        else if(name.startsWith("跟进")||name==="盘活跟进")await following(name);
        else if(name==="系统设置")settings();
        else if(name==="布局版本")layouts();
        else if(name==="导出中心")exportsPage();
        else{
            const periods=["连续预占","历史趋势","流转与贡献"].includes(name)?await history():[];
            if(token!==sequence)return;
            insights(name,periods);
        }
        root.scrollTop=0;el("deskDownload").disabled=!sheets.length;
        if(jump)[...root.querySelectorAll("h3")].find(n=>n.textContent.startsWith(jump))?.scrollIntoView();
    });
}
function initialize(){
    el("deskClose").onclick=appNav.home;
    el("deskDownload").onclick=()=>attempt(()=>downloadExcel(page,{sheets}));
}
function onReport(){
    const ctx=snapshot.ops.context;
    appNav.report();
    el("editMode").hidden=ctx.role==="只读";
    cached=null;
    selected.clear();
}
function selectedRows(rows){followTab="待建单";selected=new Set(rows.map(r=>JSON.stringify(r.slice(0,2))));return open("盘活跟进");}
function tracking(tab){followTab=tab;selected.clear();return open("盘活跟进");}
let followTab="待建单";
async function following(name){
    const tasks=await api("follow"),ctx=snapshot.ops.context;
    const byKey=new Map(tasks.map(t=>[JSON.stringify([t.sn,t.oid]),t]));
    const allowed=catalog.role!=="只读";
    const openRows=snapshot.groups["本期预占"][2].map(i=>snapshot.rows[i]);
    const today=new Date(Date.now()+8*3600000).toISOString().slice(0,10);
    const closed=t=>t.状态==="已完成"||["转交付","超期释放"].includes(t.observed);
    const overdue=t=>!closed(t)&&[t.预计交付,t.预计释放].some(d=>d&&d<today);
    appNav.badge(tasks.filter(overdue).length);
    const pct=n=>tasks.length?(100*n/tasks.length).toFixed(1)+"%":"—";
    const n=fn=>tasks.filter(fn).length;
    const status=["待跟进","需求确认中","保留预占","计划交付","计划释放","已完成"];
    const keys=["负责人","状态","预占原因","未交付原因","预计交付","预计释放","反馈","实际结果"];
    cards([["跟进资源",tasks.length],["已完成",n(closed)],["完成率",pct(n(closed))],["计划释放",n(t=>!closed(t)&&t.状态==="计划释放")],["逾期",n(overdue)],["已观测释放",n(t=>t.observed==="超期释放")],["已观测交付",n(t=>t.observed==="转交付")]]);
    notice("跟进对象为 SN 与预占 ID 组合。手工完成或后续快照明确交付、超期释放计入完成，未出现不推定释放。按计划日期与今天比较逾期。");
    const columns=["SN","预占 ID","云业务","建单基准",...keys,"后续观测","观测日期","进度"];
    const result=t=>[t.sn,t.oid,t.cloud||"",t.opened,...keys.map(k=>t[k]||""),t.observed,t.date,overdue(t)?"逾期":closed(t)?"已完成":"跟进中"];
    addSheet({name:"全部跟进",fields:columns,rows:tasks.map(result)});
    addSheet({name:"反馈历史",fields:["SN","预占 ID","时间","更新内容"],rows:tasks.flatMap(t=>t.notes.map(([stamp,note])=>[t.sn,t.oid,stamp,JSON.stringify(note)]))});
    if(name==="跟进统计"){
        for(const col of ["cloud","负责人"]){
            const groups=new Map();
            for(const t of tasks){const v=t[col]||"未填写";if(!groups.has(v))groups.set(v,[]);groups.get(v).push(t);}
            table(col==="cloud"?"业务进展":"人员进展",[col==="cloud"?"云业务":col,"跟进数","完成","计划释放","逾期","观测释放","完成率"],[...groups].map(([k,items])=>[k,items.length,items.filter(closed).length,items.filter(t=>!closed(t)&&t.状态==="计划释放").length,items.filter(overdue).length,items.filter(t=>t.observed==="超期释放").length,(100*items.filter(closed).length/items.length).toFixed(1)+"%"]));
        }
        return;
    }
    const bar=controls();
    for(const key of ["待建单","全部跟进","跟进中","逾期","已完成"]){
        button(bar,key,()=>{selected.clear();followTab=key;open(name);},followTab===key?"primary":"");
    }
    const creating=followTab==="待建单";
    const list=creating?openRows.filter(r=>!byKey.has(JSON.stringify(r.slice(0,2)))).map(r=>({sn:r[0],oid:r[1],row:r})):
        tasks.filter(t=>followTab==="全部跟进"||(followTab==="跟进中"&&!closed(t))||(followTab==="逾期"&&overdue(t))||(followTab==="已完成"&&closed(t)));
    if(creating&&!ctx.version)notice("建单需要有本期日期的正式版本。当前可预览，示例、临时数据和跨期对比不写入跟进库。",true);
    const controlsRow=controls();
    const search=field(controlsRow,"搜索 SN、订单、反馈等","search");
    const only=field(controlsRow,"筛选",creating?["全部","超过30天","超过60天","超过90天"]:["全部",...status]);
    const wrap=node(root,"div"),counter=node(controlsRow,"strong");
    const k=t=>JSON.stringify([t.sn,t.oid]);
    const values=t=>creating?[t.sn,t.oid,t.row[10],t.row[5],t.row[11],t.row[2]]:result(t);
    const heads=creating?["SN","预占 ID","云业务","时长","申请人","项目"]:columns;
    let visible=[];
    function updateCount(){counter.textContent="已选 "+list.filter(t=>selected.has(k(t))).length+" 项";}
    function draw(){
        wrap.replaceChildren();
        visible=list.filter(t=>values(t).join(" ").toLowerCase().includes(search.value.toLowerCase())&&(only.value==="全部"||(creating?parseFloat(t.row[5])>parseInt(only.value.slice(2)):t.状态===only.value)));
        const t=table(null,["选择",...heads],visible.map(t=>["",...values(t)]),(row,i)=>{
            const entry=visible[i];
            const check=node(row.cells[0],"input");check.type="checkbox";check.checked=selected.has(k(entry));
            check.onchange=()=>{if(check.checked)selected.add(k(entry));else selected.delete(k(entry));updateCount();};
            if(!creating)clickable(row.cells[1],()=>{
                const notes=entry.notes.map(([date,obj])=>[date,Object.entries(obj).map(([key,v])=>key+" · "+v).join("，")]);
                const d=el("orderDialog");el("orderName").textContent=entry.sn+" / "+entry.oid;
                el("orderRows").replaceChildren(table(null,["时间","跟进历史"],notes).parentElement);
                el("orderDownload").textContent="导出历史";el("orderDownload").onclick=()=>downloadExcel("跟进历史",{sheets:[{name:"历史",fields:["时间","跟进内容"],rows:notes}]});
                d.onclose=()=>{el("orderDownload").textContent="导出整单 Excel";d.onclose=null;};d.showModal();
            });
        });
        wrap.append(t.parentElement);updateCount();
    }
    search.oninput=only.onchange=draw;
    button(controlsRow,"全选结果",()=>{selected=new Set(visible.map(k));draw();});
    button(controlsRow,"清空",()=>{selected.clear();draw();});
    button(controlsRow,"导出列表",()=>downloadExcel(followTab,{sheets:[{name:followTab,fields:heads,rows:visible.map(values)}]}));
    draw();
    if(!allowed || creating&&!ctx.version)return;
    const block=panel(),grid=node(block,"div","","formGrid");
    const inputs=keys.map(key=>field(grid,key,key==="状态"?["",...status]:key.startsWith("预计")?"date":"text"));
    node(block,"small","空白字段保持原值，保存时追加一条历史。点击跟进记录中的 SN 可查看历史。");
    button(block,creating?"批量建单":"更新所选",async()=>{
        const targets=list.filter(t=>selected.has(k(t))).map(t=>[t.sn,t.oid]);
        const patch=Object.fromEntries(keys.map((key,i)=>[key,inputs[i].value.trim()]).filter(([,value])=>value));
        if(creating&&!patch.状态)patch.状态="待跟进";
        if(!targets.length||!Object.keys(patch).length)throw Error("请选择资源并填写需要更新的内容");
        await api("track",{id:ctx.version,keys:targets,patch,new:creating});
        selected.clear();followTab="全部跟进";await open(name);message("已保存 "+targets.length+" 项");
    },"primary");
}
function settings(){
    const admin=catalog.role==="管理员";
    const p=panel();node(p,"b",catalog.enabled?catalog.user+" · "+catalog.role:"当前为本机单用户模式");
    if(catalog.enabled)button(p,"退出登录",async()=>{await api("logout");location.reload();});
    if(!admin){notice("系统规则由管理员维护。");return;}
    node(root,"h3","预警与导入规则");
    const box=panel();
    const days=field(box,"三个累计预警阈值（天，逗号分隔）","text",catalog.rules.thresholds.join(","));
    const fields=field(box,"字段映射 · 每行 原表头=标准表头","textarea",format(catalog.rules.aliases));
    node(box,"small",snapshot.fields.join("、"));
    const states=field(box,"流出状态映射 · 每行 原状态=转交付、超期释放或其他流出中的一项","textarea",format(catalog.rules.states));
    function format(dict){return Object.entries(dict).map(([a,b])=>a+"="+b).join("\n");}
    function read(input){return Object.fromEntries(input.value.split("\n").filter(l=>l.trim()).map(line=>line.split("=").map(s=>s.trim())));}
    button(box,"保存规则",async()=>{
        await api("rules",{value:{thresholds:days.value.split(/[,，]/).map(Number),aliases:read(fields),states:read(states)}});
        location.reload();
    },"primary");
    node(box,"small","阈值只调整累计预警。固定时长分档及超30天指标保持原口径。映射在新读取工作簿时生效。");
    const backups=controls();
    button(backups,"备份数据库",async()=>saveBlob("盘活数据.sqlite3",await api("backup",{},true)));
    button(backups,"导出规则与模板",()=>saveBlob("配置.json",new Blob([JSON.stringify({rules:catalog.rules,templates:JSON.parse(localStorage.getItem("reservation-templates-v1")||"[]"),layout},null,2)])));
    const file=field(backups,"导入配置包","file");file.accept=".json";
    file.onchange=()=>attempt(async()=>{
        const data=JSON.parse(await file.files[0].text());
        if(!Array.isArray(data.templates)||!data.layout||!data.rules)throw Error("配置包无效");
        if(!confirm("使用此备份替换当前规则、布局和自定义模板？"))return;
        await api("rules",{value:data.rules});localStorage.setItem(storageKey,JSON.stringify(data.layout));localStorage.setItem("reservation-templates-v1",JSON.stringify(data.templates));location.reload();
    });
    notice("数据库备份包含业务记录及账号校验信息，请妥善保管。首次建立管理员账号后，系统将要求登录。请先备份并记住密码。",true);
    if(catalog.users.length)table("账号",["账号","角色"],catalog.users);
    const form=controls();
    const user=field(form,"账号","text"),role=field(form,"角色",["管理员","编辑","只读"]),password=field(form,"新密码（至少10位）","password");
    button(form,"新增或更新账号",async()=>{
        if(!confirm("确认保存账号 "+user.value+" 并启用登录？同名账号将更新密码和角色。"))return;
        await api("user",{name:user.value,role:role.value,password:password.value});
        location.reload();
    });
    node(root,"small","只读可分析和导出。编辑可导入、跟进和保存布局。管理员可管理版本删除、规则、账号和数据库备份。");
}
function layouts(){
    notice("完成编辑时自动保存布局版本。恢复只改变展示设置，不会切换工作簿。");
    table("布局记录",["编号","时间","名称","操作"],catalog.layouts.map(r=>[...r,""]),(tr,i)=>{
        const id=catalog.layouts[i][0];
        button(tr.lastChild,"导出",async()=>saveBlob("布局-"+id+".json",new Blob([JSON.stringify({name:"布局 "+id,version:1,layout:await api("layout",{id}),filters:{}})])));
        if(catalog.role!=="只读")button(tr.lastChild,"恢复",async()=>{
            const data=await api("layout",{id});
            if(!confirm("恢复布局 #"+id+"？当前布局将先归档。"))return;
            await api("saveLayout",{label:"恢复前备份",value:layout});layout=data;save();appNav.home();await refresh();
        });
    });
}
function exportsPage(){
    const {ops,period,scope}=snapshot;
    notice(period+"　"+scope+"。看板图片与汇报首页使用当前布局，导出前请核对筛选和手动摘要。");
    const block=panel();
    node(block,"strong","汇报材料 · 16:9");
    const buttons=controls(block);
    for(const w of [1920,3840])button(buttons,w===1920?"PNG · 1080p":"PNG · 4K",async()=>saveBlob("预占看板-"+w+".png",await boardImage(w)));
    button(buttons,"单页 PPT",()=>ppt(false),"primary");
    button(buttons,"多页 PPT",()=>ppt(true),"primary");
    node(block,"small","多页版包含看板图片、可编辑的云业务对比、时长分布、长期预警。");
    const exports=panel();node(exports,"strong","Excel · 当前范围");
    const links=controls(exports);
    button(links,"完整运营报告",()=>exportOperations(true),"primary");
    button(links,"对比汇总",()=>downloadExcel("对比汇总",{sheets:snapshot.comparison}));
    button(links,"全部明细",()=>downloadExcel("全部明细",snapshot.rows));
    button(links,"质量检查与异常",()=>{activeView="数据校验";exportOperations(false);});
    button(links,"本期透视及原始明细",()=>downloadExcel("本期预占",{rows:snapshot.groups["本期预占"][2].map(i=>snapshot.rows[i]),key:ops.unit==="台"?0:1,bundle:true,title:"本期预占",scope:period+"　"+scope}));
    node(exports,"h3","专项导出 · 打开对应页面后点击「导出本页 Excel」");
    const more=controls(exports);
    for(const v of [...menus["资源运营"],...menus["盘活管理"]])button(more,v,()=>open(v));
}
async function ppt(multi){
        const {ops,period,scope}=snapshot;
        message("正在生成演示文稿…");
        const png=await boardImage();
        const image=await new Promise((resolve,reject)=>{
            const r=new FileReader();r.onload=()=>resolve(r.result.split(",")[1]);r.onerror=reject;r.readAsDataURL(png);
        });
        const pages=[];
        if(multi){
            const title=ops.views["业务对比"],ix=[0,1,2,3,4,5,6,7,9];
            pages.push({name:"云业务预占变化 · "+ops.unit,fields:ix.map(i=>title.fields[i]),rows:title.rows.map(r=>ix.map(i=>r[i])),summary:ops.summary});
            for(const key of ["时长分布","长期预警"]){
                const v=ops.views[key];pages.push({name:key+" · "+ops.unit,fields:v.fields,rows:v.rows,summary:notes[key]});
            }
        }
        saveBlob("服务器盘活-"+(multi?"运营汇报":"看板")+".pptx",await api("presentation",{image,pages,period,scope},true));message("已生成演示文稿");
    }
// WORKSPACE_MODULES
return {open,api,onReport,initialize,root,node,button,field,notice,cards,table,clickable,panel,controls,showRows,addSheet,selectedRows,message,tracking,ppt,menus};
})();
