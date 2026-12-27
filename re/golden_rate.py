"""The ORIGINAL 73MS engine (state.bin) on a fixed picture grid, several windows in one run, with its real video init and surfaces
(golden.py replaces them, which breaks the scenes that use `blit`).
usage: python3 golden_rate.py OUTDIR 25175000/359200 start:count ...     (the port's exact rate: a rounded one gives other small steps)  start = seconds or rORDER.ROW (r17.12);  env BUF=n: another buffer (4 = SCREEN8)
Every picture k of a window is run at k/RATE seconds; between windows the clock steps 0.5 s, but stops at every picture where a script
group fires, so each event starts when it does in an uninterrupted run.  State that depends on every picture since an event began
(echo buffer, blur kick, 8 bit lowpass) is only the uninterrupted one if the window begins with the event.
Writes OUTDIR/<start>.bin (one buffer per picture) + .json; compare: tools/cmp-rate.mjs."""
import sys,os,json,math,re,struct
H=os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0,H); out,rate=os.path.abspath(sys.argv[1]),float(__import__("fractions").Fraction(sys.argv[2])); os.makedirs(out,exist_ok=True); os.chdir(H)
import emucore as E
from unicorn import *; from unicorn.x86_const import *
mu,B=E.mu,E.B; oldvbe=E.vbe
def vbe(no,a,st):
    ax=st[7]&0xffff; r=oldvbe(no,a,st)
    if ax==0x4f00:   # emucore's mode list is one byte off (7 bytes stored in an 8 byte slice): 73MS would find no mode
        es=struct.unpack('<H',bytes(mu.mem_read(a+0x22,2)))[0]; p=(es<<4)+(st[0]&0xffff)
        mu.mem_write(p+0x120,b''.join(struct.pack('<H',m) for m in sorted(E.VBEMODES)+[0xffff]))
    return r
E.vbe_handler[0]=vbe
st=E.load_snapshot(H+'/state.bin'); TIMES=json.load(open(H+'/xm_times.json')); MAIL=0x70000
mu.mem_write(B+0xd900,b'\xa1'+struct.pack('<I',MAIL)+b'\xc3'); mu.mem_write(B+0xd448,b'\xa1'+struct.pack('<I',MAIL+4)+b'\xc3')   # IMS time / order,row
mu.mem_write(B+0x749d,b'\xc3')                                                                                               # present: only captured
def setclock(ts):
    o=max([i for i in range(len(TIMES)) if TIMES[i][0]<=ts] or [0]); r=max([i for i in range(len(TIMES[o])) if TIMES[o][i]<=ts] or [0])
    mu.mem_write(MAIL,struct.pack('<II',int(ts*65536),(o<<16)|(r<<8)))
FROM=-1; ENTRY=0x7318                                   # checkpoints: CKOUT=k,k..:path-prefix saves the machine before picture k is begun, CKIN=file continues there
CKOUT=[int(x) for x in os.environ.get('CKOUT','').split(':')[0].split(',') if x]
def checkpoint(k):
    if k+1 in CKOUT: E.save_snapshot('%s%d.ck'%(os.environ['CKOUT'].split(':')[1],k+1))
if os.environ.get('CKIN'):
    st=E.load_snapshot(os.environ['CKIN']); FROM=int(re.search(r'(\d+)\.ck$',os.environ['CKIN'])[1])-1; ENTRY=0x364
pic=lambda o,r: math.ceil(TIMES[o][r]*rate-1e-6)        # the first picture at or after a row
# stretches that must not be leapt over, from the script's rows: the flare particles draw random numbers at every picture, and echo6 and echo4 use what follows; these two add up their turn and texture scroll picture by picture in float32; so does reebok with its six phases
HOLD=[(pic(12,60)-2,pic(15,16)),(pic(19,0)-2,pic(26,0)),(pic(29,0)-28,pic(32,0)+2)]; hold=lambda k: not PAGE and any(a<=k<b for a,b in HOLD)
PAGE=int(os.environ.get('PAGE','0'),16)            # PAGE=5996a (flares) or 5910e (volumesprites): also save the 64 KB texture page the sprite blitter used (the pointer patched into it) as OUT/page<k>.bin, for tools/heaptest.mjs; leaps everywhere, so the pictures themselves are not the uninterrupted ones
W=[]
for a in sys.argv[3:]:
    s,c=a.split(':'); o,r=s[1:].split('.') if s[0]=='r' else (0,0)
    W.append((max(0,int((TIMES[int(o)][int(r)] if s[0]=='r' else float(s))*rate)-1),int(c),s))
W.sort(); step=lead=int(rate/2)
FIRE=sorted({math.ceil(TIMES[int(m[1])][int(m[2])]*rate-1e-6) for m in re.finditer(r'^\s*(\d+)\s+(\d+)\s+\S',open(H+'/../docs/assets/script.unr',encoding='latin1').read(),re.M)})
FIRE=sorted({x-d for x in FIRE for d in (0,1)})       # also the picture before: an event's last run is right before its deletion (echo6 and echo4 share the texture scroll 0xc8a2c)
K=[FROM]; f=[None]; n=[0]; HASH=open(os.environ['HASH'],'w') if os.environ.get('HASH') else None
if HASH: import zlib,numpy as np
def start():
    k=K[0]; checkpoint(k)
    if k<0 or not W or HASH or k>=W[0][0]-lead or hold(k): K[0]+=1
    else: K[0]=min([k+step,max(k+1,W[0][0]-lead)]+[x for x in FIRE if x>k][:1])
    setclock(K[0]/rate)
def present():
    if PAGE and W and K[0]>=W[0][0]: open('%s/page%d.bin'%(out,K[0]),'wb').write(bytes(mu.mem_read(struct.unpack('<I',bytes(mu.mem_read(B+PAGE,4)))[0],65536)))
    if HASH and K[0]>0:                                 # HASH=file: every picture is drawn and its CRC-32 (B, G, R, 0) written, for tools/cmp-hash.mjs
        a=np.frombuffer(bytes(mu.mem_read(struct.unpack('<I',bytes(mu.mem_read(B+0x10cd70,4)))[0],256000)),np.uint32)&0xffffff; HASH.write('%d %08x\n'%(K[0],zlib.crc32(a.tobytes()))); HASH.flush()
    if not W: mu.emu_stop(); return
    k0,c,s=W[0]
    if K[0]<k0: return
    if n[0]==0: f[0]=open('%s/%s.bin'%(out,s),'wb'); W[0]=(k0:=K[0],c,s)       # nothing is drawn at time 0 (0x520): the first picture is 1
    d=bytes(mu.mem_read(B+0x10cd50+0x28*int(os.environ.get('BUF','0')),0x28)); w,h,b=struct.unpack_from('<III',d,0x10)
    f[0].write(bytes(mu.mem_read(struct.unpack_from('<I',d,0x20)[0],w*h*b//8))); n[0]+=1
    if n[0]>=c:
        f[0].close(); json.dump(dict(rate=rate,k0=k0,n=c,bpp=b),open('%s/%s.json'%(out,s),'w')); print(s,'pictures',k0,'to',k0+c-1,flush=True); W.pop(0); n[0]=0
        if not W: mu.emu_stop()
for a,fn in ((0x364,start),(0x749d,present)): mu.hook_add(UC_HOOK_CODE,lambda uc,x,y,_,fn=fn:fn(),begin=B+a,end=B+a)
E.w('ESP',st['regs']['ESP'])
try: mu.emu_start(B+ENTRY,0)
except Exception as e: print('ERR',e,hex(E.ireg('EIP')))
