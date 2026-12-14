"use strict";
const insightOptions={};
function insights(name,periods){
    const {root,node,button,field,notice,cards,table,clickable,panel,controls,showRows,addSheet}=desk;
    const ops=snapshot.ops,key=ops.unit==="单"?1:0,unit=ops.unit;
    const dims={云业务:10,代次:7,服务:8,Flavor:9,机型:6,区域:12,申请人:11,项目:2};
    const opts=insightOptions[name]??={};
    const control=controls();
    function pick(id,label,values,base){
        if(!(id in opts))opts[id]=base??values[0];
        field(control,label,values,opts[id],v=>{opts[id]=v;desk.open(name);});
        return opts[id];
    }
    const fmt=(n,d)=>d?(100*n/d).toFixed(1)+"%":"—";
    const sorted=(set)=>[...set].sort((a,b)=>a.localeCompare(b,"zh-CN",{numeric:true}));
    const count=rows=>new Set(rows.map(r=>r[key])).size;
    const active=r=>/^(true|1|是|存在|有|y)$/i.test(r[14]);
    const days=r=>/^\d+(?:\.\d+)?\s*(天|日|d)?$/i.test(r[5])?parseInt(r[5]):null;
    const historyPage=["连续预占","历史趋势"].includes(name);
    const rows=snapshot.rows.map((r,i)=>{const a=r.slice();a[10]=snapshot.clouds[i];return a;});
    const members=code=>snapshot.groups[code][2].map(i=>rows[i]);
    const curr=members("本期预占"),old=members("上期预占");
    const group=(list,fn)=>{
        const out=new Map();
        for(const r of list){
            const v=fn(r);
            if(!out.has(v))out.set(v,[]);
            out.get(v).push(r);
        }
        return out;
    };
    const value=(r,d)=>r[dims[d]]||"未填写";
    const dimension=()=>pick("dim","分析维度",Object.keys(dims),name==="规格集中度"?"Flavor":"云业务");
    function link(td,title,records){
        if(records.length)clickable(td,()=>showRows(title,records));
    }
    if(!historyPage){
        node(root,"small",snapshot.period+"　"+snapshot.scope+" · "+unit);
        addSheet({name:"分析范围",fields:["项目","说明"],rows:[["统计期间",snapshot.period],["范围",snapshot.scope],["单位",unit]]});
    }else{
        notice("使用全部正式归档，每天取最后一个有效版本，不受首页筛选限制。当前以"+unit+"统计，连续预占按 SN 识别。");
        if(!periods.length){notice("暂无正式快照，请先导入有本期时间的工作簿。",true);return;}
    }
    if(name==="流转与贡献"){
        const dim=dimension();
        const [a,b,inc,out,release]=ops.metrics;
        const n=code=>count(members(code));
        const steps=[["上期",a,"上期预占"],["新增",inc,"新增预占"],["转交付",-out,"转交付"],["超期释放",-release,"超期释放"],["其他流出",-n("其他流出"),"其他流出"],["未解释差额",-ops.gap,"待核实"],["本期",b,"本期预占"]];
        cards([["当前存量",b+unit],["长期预占率",fmt(n("age-3"),b)],["交付转化率",fmt(out,a)],["超期释放率",fmt(release,a)],["已确认消化率",fmt(out+release+n("其他流出"),a)],["新增占比",fmt(inc,b)],["优先复核",n("age-3")+unit]]);
        const plot=panel();
        node(plot,"b","存量流转 · "+unit+"　点击柱形查看明细");
        const svg=graph(plot,960,208);
        const peak=Math.max(a+inc,b,1);
        let balance=0;
        steps.forEach(([title,qty,category],i)=>{
            const x=30+132*i, before=i===6?0:balance;
            balance=before+qty;
            const y=163-Math.max(balance,before)*122/peak;
            const rect=svg("rect",{x,y,width:103,height:Math.max(2,Math.abs(qty)*122/peak),rx:4,fill:i===0||i===6?"#184989":i===5?"#d88127":qty>0?"#4078cb":"#008775"});
            rect.style.cursor="pointer";rect.onclick=()=>showRows(title,members(category));
            svg("text",{x:x+51,y:y-8},(i!==0&&i!==6&&qty>0?"+":"")+qty);
            svg("text",{x:x+51,y:190},title);
            if(i!==6)svg("line",{x1:x+103,x2:x+132,y1:163-balance*122/peak,y2:163-balance*122/peak,stroke:"#9db2c7","stroke-dasharray":"4 3"});
        });
        addSheet({name:"预占流转",fields:["环节","数量"],rows:steps.map(r=>r.slice(0,2)),chart:"bar"});
        if(ops.gap)notice("平衡差额 "+ops.gap+unit+"，请复核待核实记录。已确认消化率只计入明确流出的资源。",true);
        const pair=ops.context.pair;
        const getSet=(list)=>new Set(list.map(r=>r[key]));
        const by=r=>value(r,dim);
        let beforeRows=old;
        const prior=periods.find(([date])=>date===ops.dates[0]);
        if(prior && !ops.demo && ops.context.version && snapshot.scope.endsWith("全部资源")){
            const ids=getSet(old);
            const source=prior[1].filter(r=>active(r)&&ids.has(r[key]));
            if(getSet(source).size===ids.size)beforeRows=source;
        }
        if(pair && snapshot.scope.endsWith("全部资源") && ops.context.priorRows)beforeRows=ops.context.priorRows;
        const groups=[beforeRows,curr,members("新增预占"),members("转交付"),members("超期释放"),members("其他流出")].map(list=>group(list,by));
        const prevGroup=group(beforeRows,r=>r[key]),nowGroup=group(curr,r=>r[key]);
        const moves=[];
        for(const [id,list] of nowGroup){
            if(!prevGroup.has(id))continue;
            const from=sorted(new Set(prevGroup.get(id).map(by))).join("、"),to=sorted(new Set(list.map(by))).join("、");
            if(from!==to)moves.push([id,from,to]);
        }
        const keys=new Set(groups.flatMap(g=>[...g.keys()]));
        const lines=[...keys].map(label=>{
            const sets=groups.map(g=>g.get(label)||[]);
            const [last,now,add,deliver,expired,other]=sets.map(count);
            return {sets,row:[label,last,now,now-last,fmt(now-last,last),add,deliver,expired,other,now-last-add+deliver+expired+other]};
        }).sort((a,b)=>b.row[3]-a.row[3]);
        const major=lines.slice().sort((a,b)=>Math.abs(b.row[3])-Math.abs(a.row[3]))[0]?.row;
        const maxBy=data=>[...group(data,by)].sort((a,b)=>count(b[1])-count(a[1]))[0];
        const maxima=[["新增最多",maxBy(members("新增预占"))],["长期积压最多",maxBy(members("age-3"))],["当前占用最多",maxBy(curr)]];
        if(major){
            const insight="整体净变动 "+(b-a)+unit+"，变化最大的是 "+major[0]+"（"+(major[3]>0?"+":"")+major[3]+unit+"）。"+maxima.filter(r=>r[1]).map(([k,[v,l]])=>k+"为 "+v+" "+count(l)+unit).join("，")+"。";
            notice(insight);
            addSheet({name:"经营结论",fields:["维度","结论"],rows:[[dim,insight]]});
        }
        table("贡献度",[dim,"上期","本期","净增","环比","新增","转交付","超期释放","其他流出","组内差额"],lines.map(l=>l.row),(tr,i)=>{
            [1,2,5,6,7,8].forEach((j,k)=>link(tr.cells[j],lines[i].row[0],lines[i].sets[k]));
        });
        node(root,"small","各分组独立去重，跨组订单不可相加。组内差额包含迁移及待核实变化。"+(beforeRows===old?"当前使用表内维度，选择两份正式快照且清空筛选后可识别历史维度迁移。":"已按两期实际维度对照。"));
        if(moves.length)table("维度迁移",[key?"预占 ID":"SN","原"+dim,"新"+dim],moves);
    }
    if(name==="老化热力表"){
        const dim=dimension();
        const ranges=["0–7 天","8–15 天","16–30 天","31–60 天","61–90 天","超过 90 天","未知"];
        const data=[...group(curr,r=>value(r,dim))].map(([label,list])=>{
            const buckets=ranges.map(()=>[]);
            for(const part of group(list,r=>r[key]).values()){
                const d=part.reduce((m,r)=>Math.max(m,days(r)??-1),-1);
                buckets[d<0?6:[7,15,30,60,90,Infinity].findIndex(v=>d<=v)].push(...part);
            }
            return {line:[label,...buckets.map(count),count(list)],buckets:[...buckets,list]};
        }).sort((a,b)=>b.line[8]-a.line[8]);
        notice("按组内最长有效天数归档。绿色为短期，橙色与红色为优先复核范围。点击数量可导出对应记录。");
        table(name,[dim,...ranges,"总计"],data.map(d=>d.line),(tr,i)=>data[i].buckets.forEach((list,j)=>{
            const cell=tr.cells[j+1];
            if(list.length)cell.style.background=["#e6f6ee","#eef6da","#fff2be","#ffe2be","#ffccb4","#ffb0ad","#edf1f7","#e4efff"][j];
            link(cell,data[i].line[0]+" · "+(ranges[j]||"总计"),list);
        }),{heat:true});
    }
    if(name==="规格集中度"){
        const dim=dimension(),top=pick("top","展示范围",["5","10","20","全部"],"10");
        const groups=[...group(curr,r=>value(r,dim))].sort((a,b)=>count(b[1])-count(a[1])).slice(0,top==="全部"?Infinity:+top);
        const base=count(curr),covered=new Set();
        const oldMap=group(old,r=>value(r,dim)),ex=group(members("超期释放"),r=>value(r,dim)),out=group(members("转交付"),r=>value(r,dim));
        const data=groups.map(([label,list])=>{
            list.forEach(r=>covered.add(r[key]));
            const last=count(oldMap.get(label)||[]),d=list.map(days).filter(v=>v!==null);
            return [label,count(list),fmt(count(list),base),fmt(covered.size,base),count(list.filter(r=>days(r)>30)),d.length?Math.max(...d):"—",fmt(count(out.get(label)||[]),last),fmt(count(ex.get(label)||[]),last)];
        });
        notice("前 "+data.length+" 组覆盖 "+covered.size+unit+"，累计占比 "+fmt(covered.size,base)+"。累计覆盖跨组去重，转化和释放以上期该组存量为分母。");
        table(name,[dim,"本期","占比","累计覆盖","超30天","最长天数","交付率","超期释放率"],data,(tr,i)=>{
            link(tr.cells[1],data[i][0],groups[i][1]);link(tr.cells[4],data[i][0]+" · 超30天",groups[i][1].filter(r=>days(r)>30));
            tr.cells[3].className="bar";tr.cells[3].style.setProperty("--pct",data[i][3]);
        });
    }

    if(name==="连续预占"){
        const last=periods.at(-1)[0];
        const map=new Map(),projects=new Map(),events=[];
        let previous=new Map(),priorOrders=new Map();
        periods.forEach(([date,list],index)=>{
            const cur=group(list.filter(active),r=>r[0]);
            for(const [sn,items] of cur){
                const prev=map.get(sn);
                const orders=sorted(new Set(items.map(r=>r[1]))).join("、");
                const streak=previous.has(sn)?prev.streak+1:1;
                let reason=prev&&!previous.has(sn)?"中断后再次预占":previous.has(sn)&&prev.orders!==orders?"连续占用换单":"";
                if(prev&&prev.released && !previous.has(sn))reason="释放后再预占";
                if(reason)events.push([date,sn,orders,reason,prev.orders]);
                map.set(sn,{streak,items,orders,first:streak===1?date:prev.first});
                for(const r of items){
                    if(priorOrders.has(r[1])&&!priorOrders.get(r[1]).has(sn))events.push([date,sn,r[1],"老单追加 SN",""]);
                    const combination=JSON.stringify([r[2],r[6],r[7],r[8],r[9]]);
                    if(r[2]&&projects.has(combination)&&!projects.get(combination).has(r[1])&&!priorOrders.has(r[1]))
                        events.push([date,sn,r[1],"同项目同规格新单",r[2]]);
                }
            }
            for(const r of list){
                if(active(r)){
                    const c=JSON.stringify([r[2],r[6],r[7],r[8],r[9]]);
                    if(!projects.has(c))projects.set(c,new Set());
                    projects.get(c).add(r[1]);
                }else if(!cur.has(r[0])&&map.has(r[0])&&/超期释放|超时释放|到期释放|逾期释放|已超期释放/.test(r[15]))map.get(r[0]).released=true;
            }
            previous=cur;
            priorOrders=new Map([...group(list.filter(active),r=>r[1])].map(([k,v])=>[k,new Set(v.map(r=>r[0]))]));
        });
        const result=[...previous.keys()].map(sn=>[sn,map.get(sn)]).sort((a,b)=>b[1].streak-a[1].streak);
        notice("截至 "+last+"，按 "+periods.length+" 个已归档日期连续观察。缺失的日期无法判断，换单仍视为同一台服务器连续占用。");
        cards([1,2,3,4].map(n=>[n===4?"4 期及以上":n+" 期",result.filter(([,r])=>Math.min(r.streak,4)===n).length+" 台"]));
        table("连续占用",["SN","预占 ID","连续期数","连续起点","申请人","云业务"],result.map(([sn,d])=>[sn,d.orders,d.streak,d.first,d.items[0][11],d.items[0][10]]),(tr,i)=>link(tr.cells[0],"连续预占",result[i][1].items));
        node(root,"h3","跨期变化记录");
        table("特殊变化",["时间","SN","订单","事件","原订单或项目"],events.reverse());
    }
    if(name==="历史趋势"){
        const dim=dimension(),metric=pick("metric","指标",["预占存量","新增预占","转交付","超期释放","超过30天"]);
        const frequency=pick("period","周期",["逐期","周","月","季度"]);
        for(const [id,text] of [["start","开始日期"],["end","结束日期"]])field(control,text,"date",opts[id]||"",v=>{opts[id]=v;desk.open(name);});
        const range=periods.filter(([d])=>(!opts.start||d>=opts.start)&&(!opts.end||d<=opts.end));
        function bucket(d){
            if(frequency==="季度")return d.slice(0,4)+"Q"+Math.ceil(+d.slice(5,7)/3);
            if(frequency==="月")return d.slice(0,7);
            if(frequency==="周"){
                const date=new Date(d);date.setUTCDate(date.getUTCDate()-(date.getUTCDay()+6)%7);return date.toISOString().slice(0,10);
            }
            return d;
        }
        const dates=[...group(range,([d])=>bucket(d)).values()].map(list=>list.at(-1));
        const series=sorted(new Set(range.flatMap(([,data])=>data.map(r=>value(r,dim)))));
        const shown=(opts["series"+dim]||series.slice(0,3)).filter(k=>series.includes(k));
        const select=field(control,"对比对象 · Ctrl 多选",series);
        select.multiple=true;select.size=3;for(const o of select.options)o.selected=shown.includes(o.value);
        button(control,"应用对比",()=>{opts["series"+dim]=[...select.selectedOptions].map(o=>o.value).slice(0,8);desk.open(name);});
        const lines=[],sets=[];
        for(const [date,data] of dates){
            const array=[data,...shown.map(k=>data.filter(r=>value(r,dim)===k))].map(list=>{
                const out=[];
                for(const items of group(list,r=>r[key]).values()){
                    const current=items.filter(active),prior=items.filter(r=>/^(true|1|是|存在|有|y)$/i.test(r[13]));
                    const pattern=metric==="转交付"?/^(转交付|交付中|已转交付|交付管道|进入交付管道|已交付)$/:/^(超期释放|超时释放|到期释放|逾期释放|已超期释放)$/;
                    if(metric==="预占存量")out.push(...current);
                    else if(metric==="超过30天")out.push(...current.filter(r=>days(r)>30));
                    else if(items.every(r=>r.slice(13,15).every(s=>/^(true|false|1|0|是|否|存在|不存在|有|无|y|n)$/i.test(s)))){
                        if(metric==="新增预占"){if(!prior.length)out.push(...current);}
                        else if(!current.length&&prior.every(r=>pattern.test(r[15])))out.push(...prior);
                    }
                }
                return out;
            });
            sets.push(array);lines.push([date,...array.map(count)]);
        }
        const labels=["截止日期","全部",...shown];
        notice("各周期取最后一个快照，新增和流出为该快照的两期变化，非周期累计。最多同时对比 8 组。");
        if(lines.length){
            const plot=panel();
            lineChart(plot,labels,lines);
            button(plot,"导出趋势图 PNG",async()=>{
                const canvas=document.createElement("canvas");
                canvas.width=1920;canvas.height=740;
                const ctx=canvas.getContext("2d");
                ctx.fillStyle="white";ctx.fillRect(0,0,1920,740);
                ctx.fillStyle="#102c4b";ctx.font="bold 28px Microsoft YaHei";
                ctx.fillText(metric+" · "+unit+" · "+frequency+" · "+dim,40,45);
                ctx.save();
                ctx.translate(0,66);ctx.scale(2,2);
                ctx.font="14px Microsoft YaHei";ctx.textAlign="center";
                for(const item of plot.querySelector("svg").children){
                    const attr=k=>Number(item.getAttribute(k));
                    ctx.fillStyle=item.getAttribute("fill")||"#173452";
                    ctx.strokeStyle=item.getAttribute("stroke")||"#e3ebf5";
                    ctx.lineWidth=attr("stroke-width")||1;
                    ctx.beginPath();
                    if(item.localName==="text")ctx.fillText(item.textContent,attr("x"),attr("y"));
                    if(item.localName==="line"){
                        ctx.moveTo(attr("x1"),attr("y1"));ctx.lineTo(attr("x2"),attr("y2"));ctx.stroke();
                    }
                    if(item.localName==="polyline"){
                        for(const pt of item.points)ctx.lineTo(pt.x,pt.y);
                        ctx.stroke();
                    }
                    if(item.localName==="circle"){
                        ctx.arc(attr("cx"),attr("cy"),attr("r"),0,2*Math.PI);ctx.fill();
                    }
                }
                ctx.restore();
                ctx.font="24px Microsoft YaHei";
                [...plot.querySelectorAll("span")].forEach((s,i)=>{
                    ctx.fillStyle=s.style.color;ctx.fillText(s.textContent,30+i%5*376,655+Math.floor(i/5)*45,360);
                });
                saveBlob(metric+"趋势.png",await new Promise(cb=>canvas.toBlob(cb)));
            });
        }
        table(name,labels,lines,(tr,i)=>sets[i].forEach((s,j)=>link(tr.cells[j+1],labels[j+1],s)),{chart:"line"});
    }
    if(name==="交叉透视"){
        const dim=dimension(),sub=pick("sub","下级分组",["无",...Object.keys(dims)],"服务");
        const column=pick("col","列维度",["两期对比","流向","时长","云业务","代次","区域","服务","Flavor","机型","申请人"]);
        const sort=pick("sort","排序",["数量降序","名称","代次降序"]);
        const expanded=pick("expand","小计",["展开","折叠"]);
        const cols=column==="两期对比"?["上期预占","本期预占"]:column==="流向"?["转交付","超期释放","其他流出","待核实"]:column==="时长"?["age-0","age-1","age-2","age-3","age-4"]:sorted(new Set(curr.map(r=>value(r,column))));
        const lists=cols.map(c=>Object.hasOwn(dims,column)?curr.filter(r=>value(r,column)===c):members(c));
        const heads=cols.map(c=>Object.hasOwn(dims,column)?c:snapshot.groups[c][0]);
        const main=[...new Set(lists.flat())],result=[];
        function build(label,records,subtotal=false){
            const set=new Set(records),sets=lists.map(list=>list.filter(r=>set.has(r)));
            const values=sets.map(count);
            const line=[label,...values];
            if(column==="两期对比"){
                line.push(values[1]-values[0],fmt(values[1]-values[0],values[0]));
                const changed=new Set();
                for(const list of sets)for(const id of new Set(list.map(r=>r[key])))changed.has(id)?changed.delete(id):changed.add(id);
                const diff=records.filter(r=>changed.has(r[key]));sets.push(diff,diff);
            }else{line.push(count(records),fmt(count(records),count(main)));sets.push(records,records);}
            result.push({line,sets,subtotal});
        }
        const ranked=(list,d)=>[...group(list,r=>value(r,d))].sort(([a,l],[b,r])=>sort==="数量降序"?count(r)-count(l):a.localeCompare(b,"zh-CN",{numeric:true})*(sort==="代次降序"?-1:1));
        for(const [label,list] of ranked(main,dim)){
            const nested=sub!=="无"&&sub!==dim;
            build(label+(nested?" · 小计":""),list,nested);
            if(nested&&expanded==="展开")for(const [k,part] of ranked(list,sub))build("　↳ "+k,part);
        }
        build("总计",main,true);
        notice("按当前单位分别去重，点击单元格下钻。净增和环比展示变动涉及的全部记录。行内小计和总计独立计算。");
        table(name,[dim,...heads,...(column==="两期对比"?["净增","环比"]:["总计","占比"])],result.map(v=>v.line),(tr,i)=>{
            if(result[i].subtotal)tr.className="subtotal";
            result[i].sets.forEach((list,j)=>link(tr.cells[j+1],result[i].line[0],list));
        });
    }
}
function graph(parent,w,h){
    const ns="http://www.w3.org/2000/svg",svg=document.createElementNS(ns,"svg");
    svg.setAttribute("viewBox","0 0 "+w+" "+h);parent.append(svg);
    return (tag,attrs,text="")=>{
        const n=document.createElementNS(ns,tag);
        if(tag==="text")attrs={"text-anchor":"middle",fill:"#173452","font-size":14,...attrs};
        for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);
        n.textContent=text;svg.append(n);return n;
    };
}
function lineChart(parent,labels,lines){
    const draw=graph(parent,960,270);
    const peak=Math.max(1,...lines.flatMap(r=>r.slice(1)));
    const colors=["#184989","#008879","#ca7613","#9843bc","#c64462","#4599bf","#23704c","#945539","#597493"];
    for(let i=0;i<5;i++){
        draw("line",{x1:62,x2:913,y1:20+i*51,y2:20+i*51,stroke:"#e3ebf5"});
        draw("text",{x:26,y:25+i*51},Math.round(peak*(4-i)/4));
    }
    labels.slice(1).forEach((name,j)=>{
        const color=colors[j];
        const legend=desk.node(parent,"span"," ● "+name+"　");legend.style.color=color;
        const pts=lines.map((r,i)=>[lines.length===1?480:70+825*i/(lines.length-1),224-r[j+1]*204/peak]);
        draw("polyline",{points:pts.join(" "),fill:"none",stroke:color,"stroke-width":2.5});
        pts.forEach(([x,y],i)=>{
            draw("circle",{cx:x,cy:y,r:3,fill:color});
            if(!j&&(lines.length-1-i)%Math.ceil(lines.length/8)===0)draw("text",{x,y:252},lines[i][0]);
        });
    });
}
