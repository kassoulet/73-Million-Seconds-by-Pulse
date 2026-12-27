"""The demo's JPEG pictures as the original's own decoder leaves them in memory -> docs/assets/tlo.png, tlo2.png (its rounding differs from today's
decoders by up to 6 levels, and browsers differ among themselves).   usage: python3 jpeg_dump.py OUTDIR"""
import sys,os,struct
from PIL import Image
R=os.path.dirname(os.path.abspath(__file__)); dest=os.path.abspath(sys.argv[1]); src=open(R+'/golden_rate.py').read().split('W=[]\n')[0]
__file__=R+'/golden_rate.py'; sys.argv=['x',R,'70.0863']; exec(src)
def done():
    mu.emu_stop()
    for i in range(40):
        d=bytes(mu.mem_read(B+0x10cd50+0x28*i,0x28)); n=d[:16].split(b'\0')[0].decode('latin1'); w,h,bpp,_,p=struct.unpack('<5I',d[16:36])
        if n.lower() in ('tlo','tlo2'): Image.frombytes('RGB',(w,h),bytes(mu.mem_read(p,w*h*4)),'raw','BGRX').save('%s/%s.png'%(dest,n.lower())); print(n,w,h,bpp)
k=[0]
def start(): setclock(k[0]/rate); k[0]+=1
mu.hook_add(UC_HOOK_CODE,lambda uc,x,y,_:start(),begin=B+0x364,end=B+0x364); mu.hook_add(UC_HOOK_CODE,lambda uc,x,y,_:done(),begin=B+0x749d,end=B+0x749d)
E.w('ESP',st['regs']['ESP']); mu.emu_start(B+0x7318,0)
