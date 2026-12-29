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
        page.set_default_timeout(6500)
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
        for width in [1360,1000,825,731,390,320]:
            layout(width)
        click("#lang")
        expect(el("h1")).to_have_text("截图对比")
        for width in [320,375,690,810,1280]:
            layout(width)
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
        clean=download("#saveApp")
        assert base64.b64encode(tiny()) not in clean and b"ISC License" in clean
        assert not page.evaluate("localStorage.length||sessionStorage.length")
        page.once("dialog",lambda d:d.accept())
        click("#clear")
        expect(el("#empty")).to_be_visible()
        expect(el("#export")).to_be_disabled()
        assert page.evaluate("Array.from(document.querySelectorAll('canvas')).every(c=>c.width===1&&c.height===1)")
        payload=clean
        page.reload()
        expect(el("#changed")).to_have_text("540")
        assert not problems,problems
        print("Passed offline PNG input, masking, keyboard, exports, metadata, privacy and responsive checks",browser.version)
        context.close();browser.close()


if __name__=="__main__":
    main()
