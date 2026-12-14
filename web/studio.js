"use strict";
const studio=(()=>{
    const redo=[],multi=new Set();
    let before=null,startFilters,align=true,undoLength=0;
    const locked=item=>!!item&&(layout[item.key]?.locked||layout[rootOf(item).key]?.locked);
    function begin(){
        before=JSON.stringify(layout);startFilters=filters();undoLength=historyStack.length;
        redo.length=0;multi.clear();
    }
    function finish(){
        if(before && before!==JSON.stringify(layout)){
            desk.api("saveLayout",{label:snapshot.period,value:layout}).catch(e=>alert("本地布局已保存，版本归档失败 "+e.message));
        }
        before=null;multi.clear();
    }
    function cancel(){
        if(!before)return;
        layout=JSON.parse(before);before=null;multi.clear();historyStack.splice(undoLength);redo.length=0;
        save();setEditing(false);refresh(startFilters);
    }
    function replay(back){
        const from=back?historyStack:redo,to=back?redo:historyStack;
        if(!from.length)return;
        const settings=tableSettings(),copies=JSON.stringify(layout.copies);
        to.push(JSON.stringify(layout));layout=JSON.parse(from.pop());
        if(copies!==JSON.stringify(layout.copies))mount();else update();
        save();if(settings!==tableSettings())refresh();
    }
    function initialize(){
        const bar=$("studioTools");
        const tools=desk.controls(bar);
        desk.button(tools,"重做",()=>replay(false)).id="redo";
        desk.button(tools,"取消编辑",cancel).id="cancelEdit";
        desk.button(tools,"锁定",()=>{
            const item=current();if(!item)return;
            remember();layout[item.key]={...layout[item.key],locked:!layout[item.key]?.locked};update();save();
        }).id="lockItem";
        desk.button(tools,"复制整块",()=>{
            const item=rootOf(current());if(!item||locked(item))return;
            remember();
            const id="copy-"+Date.now(),base=bounds(item);
            layout.copies={...layout.copies,[id]:layout.copies?.[item.key]||item.key};
            layout[id]={...layout[item.key],x:base.x+24,y:base.y+30,scale:base.scale,z:Date.now()};
            for(const c of item.children)if(layout[c.key])layout["part:"+id+":"+c.node.dataset.part]=structuredClone(layout[c.key]);
            selected=id;mount();save();
        });
        desk.button(tools,"删除副本",()=>{
            const item=rootOf(current());if(!item||!layout.copies?.[item.key]||locked(item))return;
            remember();delete layout.copies[item.key];delete layout[item.key];
            for(const child of item.children)delete layout[child.key];
            selected="heading";mount();save();
        }).id="deleteCopy";
        desk.button(tools,"检查排版",()=>{tab("design");check();$("checkResult").scrollIntoView({block:"nearest"});}).id="checkLayout";
        const snap=desk.button(tools,"吸附 ✓",()=>{align=!align;snap.textContent=align?"吸附 ✓":"吸附关";});
        const block=desk.node(bar,"details");
        desk.node(block,"summary","多选、对齐与等距");
        const line=desk.controls(block);
        for(const op of ["左对齐","上对齐","横向等距","纵向等距","放大","缩小","←","→","↑","↓"])desk.button(line,op,()=>arrange(op));
        desk.node(block,"small","勾选整块后批量操作，箭头每次移动 8 个画布单位。");
        desk.node(block,"div").id="multiItems";
        desk.node(bar,"small").id="checkResult";
    }
    function copies(){
        for(const [id,key] of Object.entries(layout.copies||{})){
            const from=items.find(i=>i.key===key&&!i.parent);
            if(!from||!/^copy-\d+$/.test(id))continue;
            const clone=from.node.cloneNode(true);
            clone.dataset.key=id;clone.dataset.name+=" · 副本";delete clone.dataset.depth;
            svg.append(clone);
        }
    }
    function updateTools(){
        const item=current();
        $("lockItem").textContent=item&&layout[item.key]?.locked?"解锁":"锁定";
        $("lockItem").disabled=!item||!!(item.parent&&locked(item.parent));
        $("deleteCopy").hidden=!layout.copies?.[rootOf(item)?.key];
        $("redo").disabled=!redo.length;
        for(const input of $("properties").querySelectorAll("input,button"))input.disabled=!!locked(item);
        const list=$("multiItems");list.replaceChildren();
        for(const it of items.filter(t=>!t.parent)){
            const label=desk.node(list,"label"),chk=desk.node(label,"input");
            chk.type="checkbox";chk.checked=multi.has(it.key);chk.disabled=!!locked(it);
            chk.onchange=()=>chk.checked?multi.add(it.key):multi.delete(it.key);
            label.append(it.node.dataset.name);
        }
    }
    function arrange(op){
        const list=items.filter(i=>multi.has(i.key)&&!locked(i)&&!i.parent&&!layout[i.key]?.hidden);
        if(!list.length){$("checkResult").textContent="请先勾选需要调整的模块";return;}
        const x=["左对齐","横向等距"].includes(op),axis=x?"x":"y",size=x?"w":"h";
        const ordered=list.map(item=>({item,...bounds(item)})).sort((a,b)=>a[axis]-b[axis]);
        const first=ordered[0],last=ordered.at(-1);
        const space=(last[axis]+last.item[size]*last.scale-first[axis]-ordered.reduce((n,t)=>n+t.item[size]*t.scale,0))/Math.max(1,list.length-1);
        let pos=first[axis];remember();
        for(const it of ordered){
            const state=layout[it.item.key]||={};
            if(op.endsWith("对齐"))state[axis]=first[axis];
            else if(op.endsWith("等距")){state[axis]=pos;pos+=it.item[size]*it.scale+space;}
            else if(op==="放大"||op==="缩小")state.scale=it.scale*(op==="放大"?1.05:0.95);
            else{state.x=it.x+(op==="←"?-8:op==="→"?8:0);state.y=it.y+(op==="↑"?-8:op==="↓"?8:0);}
            Object.assign(state,bounds(it.item));
        }
        update();save();
    }
    function clear(){svg?.querySelectorAll("[data-guide]").forEach(n=>n.remove());}
    function snap(item,state){
        clear();
        if(!align)return;
        for(const [axis,len] of [["x","w"],["y","h"]]){
            let best=6,at=null;
            const scale=bounds(item).scale;
            for(const other of items){
                if(other===item||other.parent!==item.parent||!other.node.getClientRects().length)continue;
                const base=bounds(other);
                for(const f of [0,.5,1])for(const g of [0,.5,1]){
                    const goal=base[axis]+other[len]*base.scale*f;
                    const shift=goal-state[axis]-item[len]*scale*g;
                    if(Math.abs(shift)<Math.abs(best)){best=shift;at=goal;}
                }
            }
            if(at===null)continue;
            state[axis]+=best;
            if(item.parent){const base=bounds(item.parent);at=base[axis]+(at-item.parent[axis])*base.scale;}
            const line=svg.ownerDocument.createElementNS(svg.namespaceURI,"line");
            const attrs={x1:axis==="x"?at:0,x2:axis==="x"?at:1920,y1:axis==="y"?at:0,y2:axis==="y"?at:1080,stroke:"#db4287","stroke-width":2,"data-guide":1,"data-control":1,"pointer-events":"none"};
            for(const [k,v] of Object.entries(attrs))line.setAttribute(k,v);
            svg.append(line);
        }
    }
    function check(){
        if(!svg)return;
        const rect=svg.getBoundingClientRect(),issues=new Set();
        const all=[...svg.querySelectorAll("text")].filter(t=>t.getClientRects().length).map(t=>[t,t.getBoundingClientRect()]);
        const name=t=>t.closest("[data-key]").dataset.name;
        for(let i=0;i<all.length;i++){
            const [t,a]=all[i];
            if(a.left<rect.left-1||a.right>rect.right+1||a.top<rect.top-1||a.bottom>rect.bottom+1)issues.add(name(t)+" 超出画布");
            if(t.textContent.endsWith("…"))issues.add(name(t)+" 有截断");
            for(const [s,b] of all.slice(i+1))if(Math.min(a.right,b.right)-Math.max(a.left,b.left)>2&&Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>3)
                issues.add(name(t)+" 与 "+name(s)+" 文字可能重叠");
        }
        $("checkResult").textContent=[...issues].join("；")||"未发现明显文字重叠或越界。";
    }
    return {begin,finish,locked,initialize,copies,updateTools,replay,snap,clear,check,resetRedo:()=>redo.length=0};
})();
