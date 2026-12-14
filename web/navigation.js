"use strict";
const appNav=(()=>{
    const id=k=>document.getElementById(k);
    const popup=id("navPopup");
    const dialogs=["operations","desk","modal"];
    const paths={
        gear:"M10 2h4l.6 2.8 2 .9 2.5-1.4 2 3.5-2.2 1.9.2 2.4 2.5 1.6-1.7 3.6-2.9-.7-1.8 1.5-.2 3H9.5l-.6-2.9-2-.9-2.6 1.3-2-3.5 2.1-2-.2-2.3-2.3-1.6 1.8-3.5 2.8.7L9 4.8Z M15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 1 1 7 0",
        edit:"M4 16 16 4q1-1 2 0l2 2q1 1 0 2L8 20l-5 1Z M14 6l4 4 M13 20h8",
        filter:"M3 5h18l-7 8v6l-4 2v-8Z",
        expand:"M3 9V4h5m8 0h5v5m0 6v5h-5M8 20H3v-5",
        download:"M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5",
        undo:"M9 5 3 11l6 6 M3 11h11q7 0 7 8",
        redo:"M15 5l6 6-6 6m6-6H10q-7 0-7 8"
    };
    let anchor=null,auth=false;
    function close(){
        if(anchor)anchor.setAttribute("aria-expanded","false");
        anchor=null;popup.hidden=true;
    }
    function focusPage(section,dialog){
        close();
        for(const key of dialogs)if(key!==dialog&&id(key).open)id(key).close();
        if(section!=="resources" || dialog){
            document.body.classList.remove("drilling");
            id("detailPage").hidden=true;
        }
        document.body.classList.toggle("subPage",!!dialog);
        for(const b of document.querySelectorAll("#appBar button")){
            const active=(b.dataset.menu||b.id)===section;
            b.classList.toggle("current",active);
            if(active)b.setAttribute("aria-current","page");else b.removeAttribute("aria-current");
        }
    }
    function push(hash){
        if(location.hash!==hash)history.pushState(null,"",location.pathname+location.search+hash);
    }
    function home(){
        push("");focusPage("boardHome");
        if(svg)positionControls();
    }
    function detail(){focusPage("resources");}
    function show(kind,name,tabName){
        const tracking=desk.menus["盘活管理"].includes(name);
        const section=tracking?"tracking":name==="数据校验"||name==="版本与对比"?"data":
            ["布局版本","系统设置","导出中心"].includes(name)?"settings":kind==="modal"?"resources":"analytics";
        const suffix=name==="盘活跟进"?"/"+encodeURIComponent(tabName):"";
        push("#"+kind+"/"+encodeURIComponent(name)+suffix);
        focusPage(section,kind);
    }
    function compare(){
        show("modal","对比汇总");
        if(!id("modal").open)id("modal").show();
    }
    function route(){
        if(!snapshot)return;
        const [kind,code,status]=location.hash.slice(1).split("/");
        if(kind==="detail")return;
        const name=decodeURIComponent(code||"");
        if(kind==="desk"&&Object.values(desk.menus).flat().includes(name)){
            if(name==="盘活跟进")desk.tracking(decodeURIComponent(status||"待建单"));else desk.open(name);
        }else if(kind==="operations"&&Object.hasOwn(snapshot.ops.views,name))showOperations(name);
        else if(kind==="modal")compare();
        else focusPage("boardHome");
    }
    function manage(section){
        home();if(!editing)setEditing(true);tab(section);
    }
    function badge(n){
        id("lateCount").hidden=!n;id("lateCount").textContent=n;id("lateCount").title=n+" 项逾期";
    }
    function report(){
        const {ops,rows}=snapshot,ctx=ops.context;
        const [a,b]=ops.dates;
        id("sourceState").textContent=ctx.pair?"跨期 #"+ctx.pair.join(" → #"):ctx.source+(ctx.version?" · #"+ctx.version:"");
        id("sourceState").title=id("sourceState").textContent+(ctx.loaded?"　归档于 "+ctx.loaded:"");
        id("periodInfo").textContent="上期 "+(a||"未提供")+"    →    本期 "+(b||"未提供");
        id("rowInfo").textContent=rows.length.toLocaleString()+" 条记录";
        id("issueInfo").textContent=ops.issues?ops.issues+" 条待核实":ops.gap?"平衡差额 "+ops.gap:"校验通过";
        id("issueInfo").classList.toggle("warning",!!(ops.issues||ops.gap));
        id("issueInfo").title="查看数据校验结果";
        id("userName").textContent=ctx.user||"本机";
        id("avatar").textContent=(ctx.user||"本机").slice(0,1);
        id("profile").title=(ctx.user||"本机")+" · "+ctx.role;
        auth=ctx.auth;
        badge(ctx.overdue||0);
    }
    function openDetail(code,expand=false){
        drilldown.open(code);
        if(expand && id("toolPanel").hidden)id("configureDetails").click();
    }
    function menu(button){
        if(anchor===button)return close();
        close();
        if(!snapshot||busy)return;
        anchor=button;anchor.setAttribute("aria-expanded","true");
        popup.replaceChildren();
        function add(text,fn,tip){
            const b=desk.node(popup,"button",text);
            if(tip)desk.node(b,"small",tip);
            b.onclick=async()=>{
                close();
                try{await fn();}catch(e){alert(e.message);}
            };
        }
        const line=()=>desk.node(popup,"hr");
        const view=n=>add(n,()=>desk.open(n));
        const canManage=snapshot.ops.context.role!=="只读";
        switch(button.dataset.menu){
            case "analytics":
                add("运营总览",()=>showOperations("业务对比"));
                line();desk.menus["资源运营"].forEach(view);
                line();add("申请人分析",()=>showOperations("申请人"));
                add("长期预警",()=>showOperations("长期预警"));break;
            case "resources":
                add("服务器明细",()=>openDetail("all-records"));
                add("本期预占",()=>openDetail("本期预占"));
                add("按当前分类查看",()=>openDetail(id("filters").elements.namedItem("明细").value));
                add("批量查询与已保存查询",()=>openDetail("all-records",true));
                line();add("预占单清单",()=>{compare();id("orders")?.scrollIntoView();});
                add("对比汇总",compare);break;
            case "tracking":
                for(const s of ["待建单","全部跟进","跟进中","逾期","已完成"])add(s==="逾期"?"逾期跟进":s,()=>desk.tracking(s));
                line();view("跟进统计");break;
            case "data":
                if(canManage)add("数据源与导入",()=>manage("report"));
                view("版本与对比");
                add("数据校验",()=>showOperations("数据校验"));
                add("导入记录",()=>desk.open("版本与对比","最近导入"));
                if(snapshot.ops.context.role==="管理员")add("回收站",()=>desk.open("版本与对比","回收站"));
                break;
            case "settings":
                if(canManage)add("看板模板",()=>manage("templates"));
                view("布局版本");view("导出中心");line();
                add("系统设置",()=>desk.open("系统设置"),"规则、账号与备份");break;
            case "account":
                desk.node(popup,"small",id("profile").title);
                add("账号设置",()=>desk.open("系统设置"));
                if(auth)add("退出登录",async()=>{await desk.api("logout");location.reload();});break;
            case "export":
                if(svg){
                    for(const [w,title] of [[1920,"高清图片"],[3840,"4K 图片"]])
                        add(title,async()=>saveBlob("服务器盘活-"+w+".png",await boardImage(w)), "PNG");
                    line();add("单页看板",()=>desk.ppt(false),"PPT");
                    add("完整汇报",()=>desk.ppt(true),"PPT");line();
                }
                add("运营报告",()=>exportOperations(true),"Excel");
                add("当前范围明细",()=>downloadExcel("资源明细",snapshot.rows),"Excel");
                line();view("导出中心");break;
        }
        popup.hidden=false;
        const r=button.getBoundingClientRect();
        popup.style.top=(r.bottom+5)+"px";
        popup.style.left=Math.max(8,Math.min(r.left,innerWidth-popup.offsetWidth-12))+"px";
        popup.style.maxHeight=(innerHeight-r.bottom-16)+"px";
    }
    function initialize(){
        for(const b of document.querySelectorAll("[data-icon]"))b.insertAdjacentHTML("afterbegin",'<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.8" aria-hidden="true"><path d="'+paths[b.dataset.icon]+'"/></svg>');
        for(const b of document.querySelectorAll("[data-menu]")){
            b.setAttribute("aria-expanded","false");b.setAttribute("aria-controls","navPopup");
            b.onclick=()=>menu(b);
        }
        id("boardHome").onclick=id("brand").onclick=home;
        id("periodInfo").onclick=id("sourceState").onclick=()=>desk.open("版本与对比");
        id("rowInfo").onclick=()=>openDetail("all-records");
        id("issueInfo").onclick=()=>showOperations("数据校验");
        for(const [target,original] of [["undoNav","undo"],["redoNav","redo"],["cancelNav","cancelEdit"],["checkNav","checkLayout"]]){
            const control=id(original);
            const icon=id(target).querySelector("svg");
            if(icon)control.prepend(icon);
            id(target).replaceWith(control);
        }
        document.addEventListener("pointerdown",e=>{if(!popup.contains(e.target)&&!anchor?.contains(e.target))close();});
        document.addEventListener("keydown",e=>{
            if(!anchor)return;
            if(e.key==="Escape"){anchor.focus();close();}
            if(["ArrowDown","ArrowUp"].includes(e.key)){
                const list=[...popup.querySelectorAll("button")];
                const i=list.indexOf(document.activeElement);
                list[(i+(e.key==="ArrowDown"?1:-1)+list.length)%list.length]?.focus();e.preventDefault();
            }
        });
        document.addEventListener("focusin",e=>{if(anchor&&!popup.contains(e.target)&&!anchor.contains(e.target))close();});
        window.addEventListener("resize",close);
        window.addEventListener("blur",close);
        window.addEventListener("popstate",route);
    }
    return {show,home,detail,route,initialize,report,badge,manage};
})();
