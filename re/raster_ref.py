"""The checksums in tools/raster-ref.json, made again: every triangle of that file drawn alone by the original's own filler (0x612fc beams, 0x6f75c textured).
usage: python3 raster_ref.py        then: node tools/test-raster.mjs"""
import json,struct
from harness import *
REF=E.HERE+'/../tools/raster-ref.json'; J=json.load(open(REF)); H=HEAP
def fnv(b):
    h=0x811c9dc5
    for x in b: h=((h^x)*0x01000193)&0xffffffff
    return h
def beam(k,v):
    wr(H,bytes(0x200)); wr(H+0x1000,bytes(128000))
    for i in range(3): wrf(H+0x60*i+0x20,v[2*i]); wrf(H+0x60*i+0x24,v[2*i+1])
    for y in range(200): wr32(B+0x119100+4*y,H+0x1000+640*y)
    wr32(B+0x11a108,640); wr32(B+0xc8bd4,k); call(0x612fc,H,H+0x60,H+0xc0,0); return fnv(rd(H+0x1000,128000))
M=H+0x100000; T=M+0x1000; KP=M+0x20000; PL=M+0x21000; PIC=M+0x40000        # material: texture, "keep" table, palette; the same patterns as tools/test-raster.mjs
wr(T,bytes(((i&255)*7+(i>>8)*13)&255 for i in range(65536))); wr(KP,bytes(i*200>>8 for i in range(256))); wr(PL,b''.join(struct.pack('<I',(i*50>>8)*0x10000+(i*30>>8)*256+(i*55>>8)) for i in range(256)))
wr32(M+0x10,T); wr32(M+0x28,KP); wr32(M+0x2c,PL); base=bytes(b for i in range(64000) for b in (i*3&255,i*5&255,i*11&255,0))
def textured(v):
    wr(H,bytes(0x200)); wr(PIC,base)
    for i in range(3):
        for j,o in enumerate((0x20,0x24,0x2c,0x30)): wrf(H+0x60*i+o,v[4*i+j])
    for y in range(200): wr32(B+0x119100+4*y,PIC+1280*y)
    wr32(B+0x11a108,1280); call(0x6f75c,H,H+0x60,H+0xc0,M); return fnv(rd(PIC,256000))
new=dict(beams=[[*t[:7],beam(t[0],t[1:7])] for t in J['beams']],textured=[[*t[:12],textured(t[:12])] for t in J['textured']])
print('changed:',*(sum(a!=b for a,b in zip(J[k],new[k])) for k in new)); json.dump(new,open(REF,'w'),separators=(',',':'))
