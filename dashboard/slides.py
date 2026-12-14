"""PowerPoint export for the live 16:9 canvas and editable data appendices."""
from io import BytesIO
from base64 import b64decode


def presentation(payload):
    from pptx import Presentation
    from pptx.util import Inches, Pt
    from pptx.dml.color import RGBColor
    from pptx.enum.text import PP_ALIGN, MSO_ANCHOR
    from PIL import Image
    image=b64decode(payload["image"],validate=True)
    with Image.open(BytesIO(image)) as im:
        if im.format!="PNG" or im.size not in ((3840,2160),(1920,1080)):
            raise ValueError("需要 16:9 看板图片")
    prs=Presentation()
    prs.slide_width=Inches(40/3)
    prs.slide_height=Inches(7.5)
    blank=prs.slide_layouts[6]
    cover=prs.slides.add_slide(blank)
    cover.shapes.add_picture(BytesIO(image),0,0,prs.slide_width,prs.slide_height)

    def text(frame,value,size,color,bold=False,right=False):
        frame.clear()
        frame.word_wrap=True
        frame.vertical_anchor=MSO_ANCHOR.MIDDLE
        p=frame.paragraphs[0]
        p.alignment=PP_ALIGN.RIGHT if right else PP_ALIGN.LEFT
        r=p.add_run()
        r.text=str(value)
        r.font.name="Microsoft YaHei"
        r.font.size=Pt(size)
        r.font.bold=bold
        r.font.color.rgb=RGBColor.from_string(color)

    def box(x,y,w,h,*args):
        shape=slide.shapes.add_textbox(*map(Inches,(x,y,w,h)))
        text(shape.text_frame,*args)

    for block in payload.get("pages",[])[:6]:
        headers=block["fields"]
        data=block["rows"]
        if not 1<=len(headers)<=9 or len(data)>1500:
            raise ValueError("附表规模过大，建议按业务筛选后导出")
        for start in range(0,max(1,len(data)),9):
            slide=prs.slides.add_slide(blank)
            slide.background.fill.solid()
            slide.background.fill.fore_color.rgb=RGBColor.from_string("F1F5FB")
            box(.48,.25,7,.56,block["name"],25,"112E50",True)
            box(7.5,.28,5.3,.48,payload["period"],13,"49627F",False,True)
            box(.48,.88,12.35,.52,block["summary"],14,"1659AB",True)
            subset=[headers,*data[start:start+9]]
            t=slide.shapes.add_table(len(subset),len(headers),Inches(.58),Inches(1.67),Inches(12.17),Inches(.48*len(subset))).table
            if len(headers)>1:
                t.columns[0].width=Inches(2.45)
                for col in range(1,len(headers)):
                    t.columns[col].width=Inches(9.72/(len(headers)-1))
            for i,row in enumerate(subset):
                for j,val in enumerate(row):
                    cell=t.cell(i,j)
                    cell.fill.solid()
                    cell.fill.fore_color.rgb=RGBColor.from_string("153E68" if not i else "FFFFFF" if i%2 else "E3EEFC")
                    s=str(val)
                    limit=13 if not j else 10
                    text(cell.text_frame,s if len(s)<=limit else s[:limit-1]+"…",12 if len(s)>8 else 14,
                         "FFFFFF" if not i else "173452",not i or not j,j>0)
            box(.48,6.86,11,.38,payload["scope"][:64],11,"49627F")
            box(11.8,6.86,1,.38,str(len(prs.slides)),11,"49627F",True,True)
    output=BytesIO()
    prs.save(output)
    return output.getvalue()
