"""Who uses the original's rand() (0x5153c) and where its stream stands: the reference for docs/js/rand.js.
usage: python3 rand_trace.py LAST_PICTURE     prints, per picture and caller, the number of values drawn before it, the state and how many it draws.
Every picture is drawn while the flare particles live (rows 12.60 to 15.16: their draws go per picture), elsewhere every 35th."""
import sys,os,struct,math,re
R=os.path.dirname(os.path.abspath(__file__)); src=open(R+'/golden_rate.py').read().split('W=[]\n')[0]
last=int(sys.argv[1]); __file__=R+'/golden_rate.py'; sys.argv=['x',R,'25175000/359200']; exec(src)
FIRE=sorted({math.ceil(TIMES[int(m[1])][int(m[2])]*rate-1e-6) for m in re.finditer(r'^\s*(\d+)\s+(\d+)\s+\S',open(H+'/../docs/assets/script.unr',encoding='latin1').read(),re.M)})
K=[-1]; n=[0]; cur=[None]; u32=lambda a: struct.unpack('<I',bytes(mu.mem_read(a,4)))[0]
def flush():
    if cur[0]: print('picture %d from 0x%x: draws %d values after %d, state %d'%tuple(cur[0]),flush=True)
    cur[0]=None
def start():
    k=K[0]; K[0]=k+1 if k<0 or HOLD[0][0]<=k<HOLD[0][1] else min([k+35]+[x for x in FIRE if x>k][:1]); setclock(K[0]/rate)
    if K[0]>last: mu.emu_stop()
def rand():
    who=u32(E.ireg('ESP')+4)-B; g=who&~0x3ff; c=cur[0]
    if not c or c[0]!=K[0] or c[1]&~0x3ff!=g: flush(); cur[0]=[K[0],who,0,n[0],u32(E.ireg('EAX'))]
    cur[0][2]+=1; n[0]+=1
for a,fn in ((0x364,start),(0x51542,rand)): mu.hook_add(UC_HOOK_CODE,lambda uc,x,y,_,fn=fn:fn(),begin=B+a,end=B+a)
E.w('ESP',st['regs']['ESP'])
try: mu.emu_start(B+0x7318,0)
except Exception as e: print('ERR',e,hex(E.ireg('EIP')))
flush()
