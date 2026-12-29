"""Optional offline UI checks on the actual HTML release, using synthetic images."""
import os
import json
import base64
import zlib
import struct
from pathlib import Path

from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parent
HOME = "https://fixture.test/"
CANARY = "MASKPAIR-SYNTHETIC-NOT-FOR-EXPORT"


def tiny(width=160, height=90, edited=False):
    def chunk(kind, data):
        return struct.pack(">I",len(data))+kind+data+struct.pack(">I",zlib.crc32(kind+data))
    rows=[]
    for y in range(height):
        row=bytearray(b"\0")
        for x in range(width):
            if 4<=x<34 and 3<=y<30:
                row.extend(b"\0\0\0" if edited else b"\0\xff\0")
            elif edited and x>=width-18 and y>=height-10:
                row.extend(b"\0\0\0")
            else:
                row.extend(b"\xff\xff\xff")
        rows.append(row)
    return (b"\x89PNG\r\n\x1a\n"+
            chunk(b"IHDR",struct.pack(">IIBBBBB",width,height,8,2,0,0,0))+
            chunk(b"tEXt",b"Comment\0"+CANARY.encode())+
            chunk(b"IDAT",zlib.compress(b"".join(rows)))+chunk(b"IEND",b""))


def main():
    problems=[]
    with sync_playwright() as pw:
        engine = os.getenv("TEST_ENGINE", "chromium")
        if engine not in ("chromium", "firefox", "webkit"):
            raise ValueError("TEST_ENGINE must be chromium, firefox or webkit")
        browser = getattr(pw, engine).launch(executable_path=os.getenv(engine.upper()+"_PATH") or None)
        # Firefox and WebKit apply network emulation before route interception.
        # All engines allow only the in-memory fixture below.
        context=browser.new_context(offline=(engine=="chromium"),locale="en-US",accept_downloads=True,
                                    viewport={"width":1300,"height":940})
        payload=(ROOT/"index.html").read_bytes()

        def serve(route):
            if route.request.url!=HOME:
                problems.append(("outside the app",route.request.url[:50]))
                return route.abort()
            return route.fulfill(body=payload,content_type="text/html; charset=utf-8")

        context.route("**/*",serve)
        page=context.new_page()
        page.set_default_timeout(12500)
        page.on("pageerror",lambda e:problems.append(("page",str(e))))
        page.on("console",lambda m:problems.append(("console",m.text[:200])) if m.type=="error" else None)
        page.goto(HOME)
        el=page.locator
        click=page.click

        def download(selector):
            with page.expect_download() as event:
                click(selector)
            d=event.value
            assert CANARY not in d.suggested_filename
            data=d.path().read_bytes()
            assert CANARY.encode() not in data
            return data

        def layout(width):
            page.set_viewport_size({"width":width,"height":930})
            assert page.evaluate("document.documentElement.scrollWidth<=innerWidth+1"),width
            if el("#modal").is_visible():
                assert el("#modal").evaluate("n=>n.scrollWidth<=n.clientWidth+1"),width

        def upload(data):
            files=[dict(name=CANARY+str(i)+".png",mimeType="image/png",buffer=buf)
                   for i,buf in enumerate(data)]
            el("#file").set_input_files(files)

        expect(el("#export")).to_be_enabled()
        expect(el("#changed")).to_have_text("540")
        expect(el("#regions")).to_have_text("2")
        expect(el("#hidden")).to_have_text("15,088")
        # Registration is an optional diagnostic. It must never change the budget count or mask.
        for lang in ("en","zh-CN"):
            if lang!="en":click("#lang")
            click("#shift")
            expect(el("#shiftJSON")).to_be_enabled()
            assert json.loads(download("#shiftJSON"))["status"]=="stationary"
            click("#tryShift")
            expect(el("#shiftVector")).to_have_text("x +6 · y +4 px")
            expect(el("#commonArea")).to_have_text("450,152")
            expect(el("#aligned")).to_have_text("540 px")
            assert el("#alignedGrid .on").count()==6
            assert el("#originalGrid .on").count()>6
            for width in [320,375,420,480,561,730,890,1360]:
                layout(width)
            if os.getenv("CAPTURE_SHIFT")=="1":
                el("#modal").screenshot(path=ROOT/("docs/shift-"+lang+".png"))
            data=json.loads(download("#shiftJSON"))
            assert data==json.loads((ROOT/"docs/shift.json").read_bytes())
            md=download("#shiftMD")
            assert b"18843" in md and b"540" in md and b"O7, P7, N8, O8, N9, O9" in md
            el("#shiftSpot").select_option("P7")
            expect(el("#alignedGrid .pointed")).to_have_attribute("title","P7")
            el("#shiftSpot").select_option("O7")
            click("#shiftJump")
            expect(el("#cellName")).to_have_text("O7 · A (770, 324) → B (776, 328)")
            style=page.evaluate("""() => Array.from(document.querySelectorAll('.spotBox'),n=>[parseFloat(n.style.left),parseFloat(n.style.top)])""")
            assert len(style)==2 and abs((style[1][0]-style[0][0])*8.8-6)<0.01
            assert abs((style[1][1]-style[0][1])*5.4-4)<0.01
            assert el("#shiftSpot option").count()==0 and el("#alignedGrid i").count()==0
            click("#dismissCell")
            assert el("#shift").evaluate("n=>n===document.activeElement")
            expect(el("#changed")).to_have_text("18,843")
            click("#swap")
            click("#shift")
            expect(el("#shiftVector")).to_have_text("x -6 · y -4 px")
            page.keyboard.press("Escape")
            click("#demo")
            expect(el("#changed")).to_have_text("540")
        click("#lang")
        page.goto(HOME+"#shift")
        page.reload()
        expect(el("#shiftVector")).to_have_text("x +6 · y +4 px")
        click("#close")
        click("#demo")
        expect(el("#changed")).to_have_text("540")
        for width in [1360,1000,825,731,390,320]:
            layout(width)
        click("#lang")
        expect(el("h1")).to_have_text("截图对比")
        for width in [320,375,690,810,1280]:
            layout(width)
        click("#lang")
        assert el("#mapImage").count()==0
        click("#map")
        assert el("#mapImage").evaluate("img=>img.decode().then(()=>img.naturalWidth===816)")
        for width in [1350,890,480,375,320,1280]:
            layout(width)
        expected={"format":"maskpair-map/1","columns":16,"rows":10,
                  "cells":["O7","P7","N8","O8","N9","O9"]}
        assert json.loads(download("#saveMapJSON"))==expected
        assert download("#saveMapSVG").replace(b"\r\n",b"\n")==(
            ROOT/"docs/change-map.svg").read_bytes().replace(b"\r\n",b"\n")
        assert b"O7, P7, N8, O8, N9, O9" in download("#saveMapMD")
        png=download("#saveMapPNG")
        assert png.startswith(b"\x89PNG") and struct.unpack(">II",png[16:24])==(1632,1200)
        pixels=page.evaluate("""async png=>{
          const bytes=Uint8Array.from(atob(png),c=>c.charCodeAt(0));
          const bitmap=await createImageBitmap(new Blob([bytes],{type:"image/png"}));
          const c=document.createElement("canvas");c.width=1632;c.height=1200;
          const ctx=c.getContext("2d");ctx.drawImage(bitmap,0,0);
          const at=(x,y)=>Array.from(ctx.getImageData(2*x,2*y,1,1).data);
          const hits=[];
          for(let y=0;y<10;y++)for(let x=0;x<16;x++){
            const a=at(82+44*x,123+39*y),center=at(92+44*x,130+39*y);
            const name=String.fromCharCode(65+x)+(y+1);
            if(a.join()==="204,64,24,255"&&center.join()==="255,255,255,255")hits.push(name);
            else if(a.join()!=="233,238,246,255"||center.join()!=="233,238,246,255")return [name,a,center];
          }
          return hits;
        }""",base64.b64encode(png).decode())
        assert pixels==expected["cells"],pixels
        el("#spot").select_option("O7")
        click("#locateCell")
        assert el(".spotBox").count()==2
        expect(el("#cellName")).to_have_text("O7 · x 770–824 · y 324–377")
        assert el("#mapImage").count()==0 and el("#spot option").count()==0
        assert not el("#saveMapPNG").get_attribute("href")
        page.keyboard.press("Escape")
        expect(el("#cellHint")).not_to_be_visible()
        click("#lang")
        click("#export")
        click("#mapFromExport")
        assert download("#saveMapSVG").replace(b"\r\n",b"\n")==(
            ROOT/"docs/change-map-zh-CN.svg").read_bytes().replace(b"\r\n",b"\n")
        click("#close")
        click("#lang")
        page.keyboard.press("j")
        expect(el("#position")).to_have_text("2 / 2")
        page.keyboard.press("k")
        expect(el("#position")).to_have_text("1 / 2")
        click('[data-mode="swipe"]')
        el("#swipePos").fill("23")
        assert el(".seam").evaluate("n=>n.style.left")=="23%"
        click('[data-mode="diff"]')
        expect(el("#singleName")).to_have_text("Changes")
        click('[data-mode="pair"]')
        rect=el("#right").bounding_box()
        def screen(x,y):
            return (rect["x"]+x*rect["width"]/880,rect["y"]+y*rect["height"]/540)
        page.mouse.move(*screen(846,485))
        page.mouse.down()
        page.mouse.move(*screen(693,421),steps=7)
        page.mouse.up()
        expect(el("#regions")).to_have_text("1")
        expect(el("#changed")).to_have_text("262")
        for side in ["left","right"]:
            assert el("#"+side).evaluate('c=>Array.from(c.getContext("2d").getImageData(765,440,1,1).data)')==[32,38,53,255]
        page.keyboard.press("Control+z")
        expect(el("#changed")).to_have_text("540")
        click("#redo")
        expect(el("#changed")).to_have_text("262")
        click("#undo")
        click("#settings")
        el("#tolerance").fill("0.01")
        el("#aa").check()
        click("#apply")
        click("#maskButton")
        plan=json.loads(download("#saveLayout"))
        assert plan["threshold"]==0.01 and plan["includeAA"] and len(plan["masks"])==1
        el("#mx").fill("-1")
        click("#add")
        expect(el("#dialogStatus")).to_contain_text("fit the image")
        el("#layoutFile").set_input_files(str(ROOT/"examples/layout.json"))
        expect(el("#modal")).not_to_be_visible()
        expect(el("#changed")).to_have_text("540")
        click("#export")
        for width in [1024,375,320]:
            layout(width)
        click('[data-review="right"]')
        assert el("#fullReview").evaluate("c=>c.width===880&&c.clientWidth===880")
        click('[data-review="preview"]')
        assert b"Changed pixels" in download("#saveMD")
        assert json.loads(download("#saveJSON"))["hidden"]==15088
        assert download("#savePair").startswith(b"\x89PNG")
        click("#close")
        click("#open")
        upload([tiny(),tiny(200)])
        expect(el("#dialogStatus")).to_contain_text("identical dimensions")
        expect(el("#accept")).to_be_disabled()
        upload([tiny(),b"not a PNG"])
        expect(el("#dialogStatus")).to_contain_text("non-interlaced")
        expect(el("#accept")).to_be_disabled()
        upload([tiny(),tiny(edited=True)])
        expect(el("#accept")).to_be_enabled()
        click("#accept")
        expect(el("#hidden")).to_have_text("0")
        assert CANARY not in page.locator("body").inner_text()
        click("#maskButton")
        for key,value in [("mx",4),("my",3),("mw",30),("mh",27)]:
            el("#"+key).fill(str(value))
        click("#add")
        expect(el("#changed")).to_have_text("180")
        expect(el("#hidden")).to_have_text("810")
        click("#export")
        for name in ["#saveBefore","#saveAfter","#saveChanges"]:
            data=download(name)
            pixel=page.evaluate("""async text=>{
              const bytes=Uint8Array.from(atob(text),c=>c.charCodeAt(0));
              const img=await createImageBitmap(new Blob([bytes],{type:'image/png'}));
              const c=document.createElement('canvas');c.width=img.width;c.height=img.height;
              const context=c.getContext('2d');context.drawImage(img,0,0);
              const d=context.getImageData(4,3,30,27).data;
              return [img.width,img.height,d.every((v,i)=>v===[32,38,53,255][i%4])];
            }""",base64.b64encode(data).decode())
            assert pixel==[160,90,True],(name,pixel)
        click("#close")
        click("#map")
        tiny_map=json.loads(download("#saveMapJSON"))
        assert set(tiny_map)=={"format","columns","rows","cells"}
        assert tiny_map["columns"]==5 and tiny_map["rows"]==2
        for name in ["#saveMapMD","#saveMapSVG"]:
            rendered=download(name)
            assert b"data:image" not in rendered and b"<script" not in rendered
        click("#close")
        clean=download("#saveApp")
        assert base64.b64encode(tiny()) not in clean and b"ISC License" in clean
        assert not page.evaluate("localStorage.length||sessionStorage.length")
        page.once("dialog",lambda d:d.accept())
        click("#clear")
        expect(el("#empty")).to_be_visible()
        expect(el("#export")).to_be_disabled()
        expect(el("#map")).to_be_disabled()
        expect(el("#shift")).to_be_disabled()
        assert page.evaluate("Array.from(document.querySelectorAll('canvas')).every(c=>c.width===1&&c.height===1)")
        payload=clean
        # An offline copy without a fragment starts on the ordinary checkout example.
        page.goto(HOME)
        page.reload()
        expect(el("#changed")).to_have_text("540")
        assert not problems,problems
        print("Passed offline PNG input, shift check, two grid locators, masking, keyboard, exports, metadata, privacy and responsive checks",browser.version)
        context.close();browser.close()


if __name__=="__main__":
    main()
