"""The original's 3D scenes opened up: what it has in memory while it draws given pictures (offline reference for tools/cmp-scene.mjs).
usage: python3 scene_dump.py OUT K[,K..]      K = picture numbers (25175000/359200 per second); about 10 s + 0.2 s per 35 pictures; CKIN=file.ck starts at a checkpoint of golden_rate.py
Writes OUT.json: per scene call the camera record, lights, objects (matrices, corners in object and camera space, normals, texture coordinates,
faces, materials with texture, palette and blend table) and every call of the triangle fillers 0x612fc / 0x6f75c, and OUT.<k>.<call>.pre / .buf (the
target buffer before and after the call), OUT.<k>.<buffer> (the SCREEN* buffers at the end of the picture)."""
import sys,os,struct,pickle,math,re,json
R=os.path.dirname(os.path.abspath(__file__))+'/'
src=open(R+'golden_rate.py').read().split('W=[]\n')[0].replace("H=os.path.dirname(os.path.abspath(__file__))","H=%r"%R[:-1])
OUT=os.path.abspath(sys.argv[1]); KS=sorted(int(x) for x in sys.argv[2].split(',')); FILLS=int(os.environ.get('FILLS','1'))
sys.argv=['x',os.path.dirname(OUT),repr(25175000/359200)]; exec(src)
TIMES_=TIMES; step=35
FIRE=sorted({math.ceil(TIMES[int(m[1])][int(m[2])]*rate-1e-6) for m in re.finditer(r'^\s*(\d+)\s+(\d+)\s+\S',open(H+'/../docs/assets/script.unr',encoding='latin1').read(),re.M)})
K=[FROM]; res=[]; cur=[None]; todo=list(KS)
rd=lambda a,n: bytes(mu.mem_read(a,n)); u32=lambda a: struct.unpack('<I',rd(a,4))[0]
def start():
    k=K[0]
    if k<0 or not todo or k>=todo[0]-3: K[0]+=1
    else: K[0]=min([k+step,max(k+1,todo[0]-3)]+[x for x in FIRE if x>k][:1])
    setclock(K[0]/rate); cur[0]=dict(k=K[0],calls=[]) if todo and K[0]==todo[0] else None
def present():
    if cur[0] is not None:
        c=cur[0]; c['bufs']={}
        for n in range(17):
            d=rd(B+0x10cd50+0x28*n,0x28); w,h,b=struct.unpack_from('<III',d,0x10)
            if w: c['bufs'][d[:16].split(b'\0')[0].decode()]=(b,rd(struct.unpack_from('<I',d,0x20)[0],w*h*b//8))
        res.append(c); todo.pop(0)
    if not todo: mu.emu_stop()
REG=lambda: [E.ireg(r) for r in ('EAX','EDX','EBX','ECX','ESP')]
def filler(fn):
    def h():
        c=cur[0]
        if c is None: return
        a,d,b,m,_=REG(); c['calls'].append(('fill',fn,u32(B+0xc8bd4),rd(a,0x60),rd(d,0x60),rd(b,0x60),m,rd(B+0x11a11c,4)))
    return h
CAM=[0]
def scene_pre(): CAM[0]=REG()[0]
def scene_in():          # 0x2b21f: camera record eax
    c=cur[0]
    if c is None: return
    a=CAM[0]; no=u32(B+0x10d934); os_=u32(B+0x10d908); nl=u32(B+0x10d940); L=u32(B+0x10d91c)
    c['before']=c.get('before',[])+[rd(u32(a+4),64000*u32(a+8)//8)]; c['calls'].append(('scene',rd(a,0xe0),[rd(os_+i*0x36c,0x36c) for i in range(no)],[rd(L+i*0x100,0x100) for i in range(nl)],rd(B+0x10d880,0x100),rd(B+0xcec60,0xb0)))
def scene_mid():         # 0x2b3df: objects processed
    c=cur[0]
    if c is None: return
    os_=u32(B+0x10d908); no=u32(B+0x10d934); o=[]
    for i in range(no):
        r=rd(os_+i*0x36c,0x36c); fp,nf=struct.unpack_from('<II',r,0x18); F=rd(fp,nf*0x3c); vs=set()
        for j in range(nf): vs.update(struct.unpack_from('<III',F,j*0x3c+0x30))
        mats={m:rd(m,0x100)+b''.join(rd(u32(m+q),n) if u32(m+q)>0x1000000 else bytes(n) for q,n in ((0x10,262144),(0x28,256),(0x2c,1024))) for m in {struct.unpack_from('<I',F,j*0x3c)[0] for j in range(nf)}}
        o.append((r,fp,F,{v:rd(v,0x60) for v in vs},mats))
    c['calls'].append(('objs',o,rd(B+0xcec60,0xc0)))
def buf16():             # 0x2bc31: all polygons drawn
    c=cur[0]
    if c is None: return
    a=u32(B+0x10d8dc); c['calls'].append(('after',rd(u32(a+4),64000*u32(a+8)//8),u32(a+8)))
H_=[(0x364,start),(0x749d,present),(0x2b21f,scene_pre),(0x2b3df,scene_in),(0x2b3df,scene_mid),(0x2bc31,buf16)]+([(x,filler(x)) for x in (0x612fc,0x6f75c,0x617f0)] if FILLS else [])
for a,fn in H_: mu.hook_add(UC_HOOK_CODE,lambda uc,x,y,_,fn=fn:fn(),begin=B+a,end=B+a)
E.w('ESP',st['regs']['ESP'])
try: mu.emu_start(B+ENTRY,0)
except Exception as e: print('ERR',e,hex(E.ireg('EIP')))
out=[]
for c in res:
    o=dict(k=c['k'],scenes=[]); cur=None
    for x in c['calls']:
        if x[0]=='scene': cur=dict(cam=struct.unpack_from('<56f',x[1]),lights=[struct.unpack_from('<64f',l) for l in x[3]],fills=[]); o['scenes'].append(cur)
        elif x[0]=='objs':
            cur['objs']=[]
            for r_,fp,Fc,vs,mats in x[1]:
                ids={v:i for i,v in enumerate(sorted(vs))}; n=len(Fc)//0x3c; mm=list(mats)
                cur['objs'].append(dict(fflags=sorted({struct.unpack_from('<I',Fc,j*0x3c+4)[0] for j in range(n)}),faces=[[mm.index(struct.unpack_from('<I',Fc,j*0x3c)[0])]+list(struct.unpack_from('<4f',Fc,j*0x3c+0x14))[:3]+[ids[v] for v in struct.unpack_from('<III',Fc,j*0x3c+0x30)]+[struct.unpack_from('<I',Fc,j*0x3c+0x20)[0]] for j in range(n)],
                  verts=[struct.unpack_from('<24f',vs[v]) for v in sorted(vs)], out=[struct.unpack_from('<I',vs[v],0x3c)[0] for v in sorted(vs)], mats=[mats[m].hex() for m in mm], M=struct.unpack_from('<219f',r_)))
        elif x[0]=='fill': cur['fills'].append([x[1],x[2]]+[f for q in x[3:6] for f in struct.unpack_from('<2f',q,0x20)+struct.unpack_from('<2f',q,0x2c)]+[struct.unpack('<f',x[7])[0]])
        elif x[0]=='after': open('%s.%d.%d.buf'%(OUT,c['k'],len(o['scenes'])-1),'wb').write(x[1]); cur['bpp']=x[2]
    for i,b in enumerate(c.get('before',[])): open('%s.%d.%d.pre'%(OUT,c['k'],i),'wb').write(b)
    for n,(b,d) in c['bufs'].items():
        if n.startswith('screen'): open('%s.%d.%s'%(OUT,c['k'],n),'wb').write(d)
    out.append(o)
class Enc(json.JSONEncoder): pass
s=json.dumps(out).replace('NaN','null').replace('-Infinity','null').replace('Infinity','null'); open(OUT+'.json','w').write(s)
