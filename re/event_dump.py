"""What every event (effect) of the original leaves in its output buffer, for given pictures: the reference for tools/cmp-events.mjs.
usage: python3 event_dump.py OUT K[,K..]     env RAND=c,state: rand() stands at `state` when picture c begins to draw from it (after a leap over the particles); WARM=n: draw the n pictures before each K too (for effects that keep something), default 3
Hooks the event loop (0x4eff = call [event+0x24], 0x4f02 = after it).  Writes OUT.<k>.json (events in order: name, buffer, its order) and
OUT.<k>.bin (the output buffers one after the other)."""
import sys,os,struct,math,re,json
R=os.path.dirname(os.path.abspath(__file__)); src=open(R+'/golden_rate.py').read().split('W=[]\n')[0]
OUT=os.path.abspath(sys.argv[1]); KS=sorted(int(x) for x in sys.argv[2].split(',')); WARM=int(os.environ.get('WARM','3'))
__file__=R+'/golden_rate.py'; sys.argv=['x',os.path.dirname(OUT),repr(25175000/359200)]; exec(src)
FIRE=sorted({math.ceil(TIMES[int(m[1])][int(m[2])]*rate-1e-6) for m in re.finditer(r'^\s*(\d+)\s+(\d+)\s+\S',open(H+'/../docs/assets/script.unr',encoding='latin1').read(),re.M)})
FIRE=sorted({x-d for x in FIRE for d in (0,1)})       # also the picture before: an event's last run is right before its deletion (echo6 and echo4 share the texture scroll 0xc8a2c)
K=[FROM]; now=[None]; ev=[0]; todo=list(KS); rd=lambda a,n: bytes(mu.mem_read(a,n)); u32=lambda a: struct.unpack('<I',rd(a,4))[0]
def start():
    k=K[0]; checkpoint(k); lead=(todo[0]-WARM) if todo else k
    K[0]=k+1 if k<0 or k>=lead else min([k+35,max(k+1,lead)]+[x for x in FIRE if x>k][:1])
    setclock(K[0]/rate); now[0]=([],open('%s.%d.bin'%(OUT,K[0]),'wb')) if todo and K[0]==todo[0] else None
def before(): ev[0]=E.ireg('EBX')
def after():
    e=ev[0]; ev[0]=0                       # 0x4f02 is also reached for an empty slot
    if now[0] is None or not e: return
    name=lambda a: rd(a,16).split(b'\0')[0].decode('latin1'); d=u32(e+0x40); o=None
    if d>B:
        n=name(d); w,h,b=struct.unpack('<III',rd(d+0x10,12))
        if n and 0<w<=640 and 0<h<=480 and b in (8,16,32) and u32(d+0x20): o=[n,b]; now[0][1].write(rd(u32(d+0x20),w*h*b//8))
    now[0][0].append([name(e),name(e+0x10),o,struct.unpack('<f',rd(B+0x11802c,4))[0]])
def present():
    if now[0] is not None: now[0][1].close(); json.dump(now[0][0],open('%s.%d.json'%(OUT,K[0]),'w')); todo.pop(0)
    if not todo: mu.emu_stop()
for a,fn in ((0x364,start),(0x4eff,before),(0x4f02,after),(0x749d,present)): mu.hook_add(UC_HOOK_CODE,lambda uc,x,y,_,fn=fn:fn(),begin=B+a,end=B+a)
if os.environ.get('RAND'):
    at=[int(x) for x in os.environ['RAND'].split(',')]
    def rand():
        if at and K[0]>=at[0]: mu.mem_write(E.ireg('EAX'),struct.pack('<I',at[1])); at.clear()
    mu.hook_add(UC_HOOK_CODE,lambda uc,x,y,_:rand(),begin=B+0x51542,end=B+0x51542)
E.w('ESP',st['regs']['ESP'])
try: mu.emu_start(B+ENTRY,0)
except Exception as e: print('ERR',e,hex(E.ireg('EIP')))
