import math,sys
def ok2rgb(L,C,H):
    a=C*math.cos(math.radians(H)); b=C*math.sin(math.radians(H))
    l=(L+0.3963377774*a+0.2158037573*b)**3; m=(L-0.1055613458*a-0.0638541728*b)**3; s=(L-0.0894841775*a-1.2914855480*b)**3
    r=4.0767416621*l-3.3077115913*m+0.2309699292*s
    g=-1.2684380046*l+2.6097574011*m-0.3413193965*s
    bb=-0.0041960863*l-0.7034186147*m+1.7076147010*s
    out=[];clip=False
    for v in (r,g,bb):
        if v<-0.0005 or v>1.0005: clip=True
        v=min(1,max(0,v))
        out.append(12.92*v if v<=0.0031308 else 1.055*v**(1/2.4)-0.055)
    return out,clip
def hx(rgb): return '#%02X%02X%02X'%tuple(round(c*255) for c in rgb)
def lum(h,wash=False):
    v=[int(h[i:i+2],16)/255 for i in (1,3,5)]
    if wash: v=[(16+c*219)/255 for c in v]   # limited-range signal shown as full range: lifted black, dimmed white
    v=[c/12.92 if c<=0.04045 else ((c+0.055)/1.055)**2.4 for c in v]
    return 0.2126*v[0]+0.7152*v[1]+0.0722*v[2]
def cr(a,b,w=False):
    x,y=lum(a,w),lum(b,w); x,y=max(x,y),min(x,y); return (x+0.05)/(y+0.05)
D=dict(bg=(.17,.022,265),s1=(.215,.024,265),s2=(.265,.026,265),s3=(.33,.028,265),line=(.40,.026,265),lineStrong=(.63,.022,265),
 text=(.955,.012,90),text2=(.82,.014,265),text3=(.71,.018,265),accent=(.80,.14,80),onAccent=(.20,.03,80),focus=(.955,.03,90),onFocus=(.17,.022,265),
 ok=(.80,.15,155),danger=(.74,.15,25),info=(.78,.09,240),live=(.56,.19,27))
Lt=dict(bg=(.965,.006,90),s1=(1,0,0),s2=(.93,.008,90),s3=(.89,.010,90),line=(.84,.010,90),lineStrong=(.56,.015,265),
 text=(.21,.022,265),text2=(.40,.022,265),text3=(.48,.020,265),accent=(.80,.14,80),onAccent=(.20,.03,80),accentText=(.47,.10,75),focus=(.21,.022,265),onFocus=(.965,.006,90),
 ok=(.47,.12,155),danger=(.50,.18,27),info=(.48,.12,250),live=(.56,.19,27))
for name,P in (('dark',D),('light',Lt)):
    H={k:hx(ok2rgb(*v)[0]) for k,v in P.items()}
    print(name)
    for k,v in P.items(): print('  %-11s oklch(%.3f %.3f %d) %s%s'%(k,v[0],v[1],v[2],H[k],' CLIP' if ok2rgb(*v)[1] else ''))
    pairs=[('text','bg'),('text','s1'),('text','s2'),('text','s3'),('text2','bg'),('text2','s2'),('text3','bg'),('text3','s1'),('text3','s2'),
     ('accent','bg'),('accent','s2'),('onAccent','accent'),('focus','bg'),('focus','s2'),('onFocus','focus'),('lineStrong','bg'),('lineStrong','s2'),('line','bg'),
     ('ok','bg'),('ok','s2'),('danger','bg'),('danger','s2'),('info','bg'),('info','s2'),('text','live')]
    if name=='light': pairs+=[('accentText','bg'),('accentText','s2'),('accentText','s1'),('text3','s3')]
    for a,b in pairs: print('  %s on %s: %.2f  wash %.2f'%(a,b,cr(H[a],H[b]),cr(H[a],H[b],True)))
print('old gold on old bg',cr('#e2b13c','#0b0d12'),cr('#e2b13c','#0b0d12',True), 'white/black wash',cr('#FFFFFF','#000000',True))
