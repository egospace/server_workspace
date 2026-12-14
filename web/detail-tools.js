const detailTools=(()=>{
    const el=id=>document.getElementById(id);
    const allowed=[7,8,9,10,6,12,11];
    let dims=[7,8,9],columns=[],widths={},conditions={},sort=null,fields=[],source=[],refresh,mode=false;
    let advanced={},checked=new Set();
    const panel=el("toolPanel");
    function element(tag,label,parent){
        const item=document.createElement(tag);
        item.textContent=label;parent.append(item);return item;
    }
    function button(parent,label,action){
        const b=element("button",label,parent);b.onclick=action;return b;
    }
    function state(){return {columns,widths,conditions,sort,dims,advanced};}
    function reset(names,rows,callback,saved={}){
        fields=names;source=rows;refresh=callback;
        columns=saved.columns||fields.map((_,i)=>i);widths=saved.widths||{};
        conditions=saved.conditions||{};sort=saved.sort||null;dims=saved.dims||[7,8,9];
        advanced=saved.advanced||{};checked.clear();
        panel.hidden=true;
    }
    function filter(rows,values=conditions,extra=advanced){
        const selections=Object.entries(values).map(([i,list])=>[i,new Set(list)]);
        const ids=new Set((extra.ids||"").split(/[\s,，;；]+/).filter(Boolean));
        const tests=Object.entries(extra.tests||{});
        return rows.filter(r=>(!ids.size||ids.has(r[0])||ids.has(r[1]))&&
            selections.every(([i,set])=>set.has(r[i]))&&tests.every(([i,v])=>
                (v.values?v.values.includes(r[i]):r[i].toLowerCase().includes(v.term.toLowerCase()))!==v.exclude));
    }
    function ordered(rows){
        if(!sort)return rows;
        const {index,sign}=sort;
        const compare=new Intl.Collator("zh-CN",{numeric:true}).compare;
        return rows.slice().sort((a,b)=>{
            if(index===5&&isFinite(parseFloat(a[index]))&&isFinite(parseFloat(b[index])))
                return sign*(parseFloat(a[index])-parseFloat(b[index]));
            return sign*compare(a[index],b[index]);
        });
    }
    function draw(){
        panel.replaceChildren();
        const filterRow=element("div","",panel);filterRow.className="actions";
        const picker=element("select","",filterRow);
        picker.setAttribute("aria-label","筛选字段");
        fields.forEach((f,i)=>picker.add(new Option(f,i)));
        const values=element("select","",filterRow);
        values.multiple=true;values.size=4;values.setAttribute("aria-label","筛选值");
        picker.onchange=()=>{
            const i=picker.value;
            values.replaceChildren();
            for(const v of [...new Set(source.map(r=>r[i]))].sort())
                values.add(new Option(v||"（空白）",v,false,conditions[i]?.includes(v)));
        };
        picker.onchange();
        const fuzzy=element("input","",filterRow);fuzzy.placeholder="当前列包含…";
        const exclude=element("label","排除",filterRow),neg=element("input","",exclude);neg.type="checkbox";
        button(filterRow,"应用筛选",()=>{
            const list=[...values.selectedOptions].map(o=>o.value);
            const i=picker.value;
            delete conditions[i];advanced.tests||={};delete advanced.tests[i];
            if(fuzzy.value.trim())advanced.tests[i]={term:fuzzy.value.trim(),exclude:neg.checked};
            else if(list.length&&neg.checked)advanced.tests[i]={values:list,exclude:true};
            else if(list.length)conditions[i]=list;
            draw();refresh();
        });
        button(filterRow,"清空条件",()=>{conditions={};advanced={};sort=null;el("findRow").value="";draw();refresh();});
        const bulk=element("div","",panel);bulk.className="actions";
        const paste=element("textarea","",bulk);paste.rows=2;paste.cols=42;
        paste.placeholder="粘贴多个 SN 或预占 ID，按换行、空格或逗号分隔";paste.value=advanced.ids||"";
        button(bulk,"批量查询",()=>{advanced.ids=paste.value.trim();refresh();});
        const saved=new Map(JSON.parse(localStorage.getItem("reservation-search")||"[]"));
        const savedList=element("select","",bulk);
        for(const name of saved.keys())savedList.add(new Option(name,name));
        button(bulk,"保存查询",()=>{
            const name=prompt("查询名称");if(!name?.trim())return;
            saved.set(name,{...state(),query:el("findRow").value});
            localStorage.setItem("reservation-search",JSON.stringify([...saved]));draw();
        });
        button(bulk,"应用查询",()=>{
            const config=saved.get(savedList.value);if(!config)return;
            reset(fields,source,refresh,config);el("findRow").value=config.query;
            panel.hidden=false;draw();refresh();
        });
        element("small","按 Ctrl 多选，同列任选其一，不同列同时满足。",filterRow);
        const opts=element("div","",panel);opts.className="actions";
        element("strong",mode?"透视顺序":"明细列",opts);
        const list=mode?dims:columns;
        const col=element("select","",opts);
        col.setAttribute("aria-label","配置字段");
        const choices=mode?allowed:fields.map((_,i)=>i);
        for(const i of [...list,...choices.filter(i=>!list.includes(i))]){
            col.add(new Option((list.includes(i)?(list.indexOf(i)+1)+" · ":"未显示 · ")+fields[i],i));
        }
        function move(step){
            const i=Number(col.value),at=list.indexOf(i);
            if(!step){
                if(at<0)list.push(i);
                else if(list.length>1)list.splice(at,1);
            }else if(at>=0 && at+step>=0 && at+step<list.length){
                list.splice(at,1);list.splice(at+step,0,i);
            }
            draw();panel.querySelector('[aria-label="配置字段"]').value=i;
            panel.querySelector('[aria-label="配置字段"]').onchange();
            refresh();
        }
        const toggle=button(opts,"",()=>move(0));
        button(opts,"前移",()=>move(-1));button(opts,"后移",()=>move(1));
        const label=element("label","列宽 px",opts);label.hidden=mode;
        const width=element("input","",label);width.type="number";width.min=100;width.max=720;
        width.onchange=()=>{widths[col.value]=Math.min(720,Math.max(100,Number(width.value)));refresh();};
        col.onchange=()=>{
            width.value=widths[col.value]||155;
            toggle.textContent=list.includes(+col.value)?"移除":"添加";
        };
        col.onchange();
        button(opts,"恢复默认",()=>{
            if(mode)dims=[7,8,9];
            else{columns=fields.map((_,i)=>i);widths={};sort=null;}
            draw();refresh();
        });
        if(mode)element("small",dims.map(i=>fields[i]).join(" → "),panel);
    }
    function setMode(value){
        mode=value;
        el("configureDetails").textContent=mode?"筛选与透视维度":"筛选与列设置";
        if(!panel.hidden)draw();
    }
    el("configureDetails").onclick=()=>{panel.hidden=!panel.hidden;if(!panel.hidden)draw();};
    function rawTable(rows,onOrder){
        const quick=el("quickQuery");
        quick.hidden=false;quick.replaceChildren();
        const count=element("small","",quick);
        function status(){count.textContent="筛选前 "+source.length+" 条 · 已选 "+checked.size+" 条";}
        status();
        button(quick,"选中本页",()=>{rows.forEach(r=>checked.add(r));refreshPage();});
        button(quick,"清空选择",()=>{checked.clear();refreshPage();});
        button(quick,"导出所选",()=>{if(checked.size)downloadExcel("选中明细",[...checked]).catch(e=>alert(e.message));else alert("请先勾选记录");});
        button(quick,"复制选中行",()=>copy([...checked].map(r=>columns.map(i=>r[i]).join("\t")).join("\n")));
        if(snapshot.ops.context.version && snapshot.ops.context.role!=="只读")
            button(quick,"加入跟进",()=>{if(checked.size)desk.selectedRows([...checked]);else alert("请先选择本期在占记录");});
        element("small","双击内容复制单元格",quick);
        async function copy(text){
            if(!text)return;
            try{await navigator.clipboard.writeText(text);count.textContent="复制成功";}catch{count.textContent="浏览器未允许复制";}
        }
        function refreshPage(){el("detailHead").replaceChildren();rawTable(rows,onOrder);}
        const head=el("detailHead").insertRow();
        for(const i of columns){
            const th=element("th","",head);
            const b=button(th,fields[i]+(sort?.index===i?(sort.sign===1?" ↑":" ↓"):" ↕"),()=>{
                sort={index:i,sign:sort?.index===i?-sort.sign:-1};refresh();
            });
            b.className="textLink";
            th.style.minWidth=(widths[i]||155)+"px";
        }
        const body=el("detailBody");body.replaceChildren();
        for(const r of rows){
            const tr=body.insertRow();
            for(const i of columns){
                const td=tr.insertCell();
                if(widths[i])td.style.width=td.style.maxWidth=td.style.minWidth=widths[i]+"px";
                if(i===1)button(td,r[i],()=>onOrder(r[i])).className="textLink";
                else td.textContent=r[i];
                td.ondblclick=()=>copy(r[i]);
                if(i===columns[0]){
                    const chk=document.createElement("input");chk.type="checkbox";chk.checked=checked.has(r);
                    chk.setAttribute("aria-label","选择 "+r[0]);td.prepend(chk);
                    chk.onchange=()=>{chk.checked?checked.add(r):checked.delete(r);status();};
                }
            }
        }
        el("detailScroll").style.setProperty("--frozen",head.cells[0].getBoundingClientRect().width+"px");
    }
    function sync(rows){
        const allowed=new Set(rows);
        for(const r of checked)if(!allowed.has(r))checked.delete(r);
        el("quickQuery").hidden=mode;
        return [...Object.entries(advanced.tests||{}).map(([i,v])=>fields[i]+(v.exclude?" 排除 ":" 包含 ")+(v.term||v.values.join("、"))),advanced.ids?"批量 ID 筛选":""].filter(Boolean).join("　");
    }
    return {state,reset,filter,ordered,rawTable,setMode,sync};
})();
