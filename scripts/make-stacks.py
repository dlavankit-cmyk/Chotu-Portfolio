# Makes the three combined street videos from videos/. Run from the repo root: python3 scripts/make-stacks.py
# make-loops.py reads SRC and SHORT from here, so both kinds of video start at the same moment.
# Each film: source file, second it starts at. The stretches avoid black frames, white flashes and end logos.
import subprocess, os
V9='videos/'
OUT='public/media/loop'
SRC={'varun-r1':('VARUN R1 V2 .mp4',27.3),'0729':('0729 (2)(2).mp4',14),'fitness-influencer':('Fitness influencer work.mp4',4.9),'amin-x-nykaa':('AMIN X NYKAA V3.mp4',34),'karan-johar-qa':('Karan Johar Q&A(v18).mp4',24),'hackathon-reel':('Hackathon Reel.mp4',24),'nba-x-budx-bts':('NBA x BUDX ( bts ) .mp4',64),'adidas-collab':('ADIDAS COLLAB.mp4',1),'t20-campaign':('T20 CAMPAIGN 01.mp4',18),'hype-creation':('HYPE CREATION.mp4',21.4)}
SHORT=('fitness-influencer','hype-creation')
G=.035;V=9/16
def people():
    w=V*2+G;h=V/(4/3)
    return [w,h+G+1,[('nba-x-budx-bts',0,0,V,h),('hackathon-reel',V+G,0,V,h),('amin-x-nykaa',0,h+G,V,1),('karan-johar-qa',V+G,h+G,V,1)]]
def brands():
    w=V*2+G;h=w/2
    return [w,h+G+1,[('hype-creation',0,0,w,h),('adidas-collab',0,h+G,V,1),('t20-campaign',V+G,h+G,V,1)]]
def sport():
    H=1.46;s=(H-G)/2
    return [H*V+G+s*V,H,[('varun-r1',0,0,H*V,H),('0729',H*V+G,0,s*V,s),('fitness-influencer',H*V+G,s+G,s*V,s)]]
e=lambda v:int(round(v/2)*2)
if __name__=='__main__':
    os.makedirs(OUT,exist_ok=True)
    for n,(w,h,it) in dict(sport=sport(),people=people(),brands=brands()).items():
        k=1280/h; W,H=e(w*k),1280
        args=['ffmpeg','-v','error','-y'];f=[];cells=[]
        for i,(s,x,y,a,b) in enumerate(it):
            fn,t=SRC[s]
            args+=(['-ss',str(t),'-t','8','-i',V9+fn] if s not in SHORT else ['-ss',str(t),'-t','4','-i',V9+fn])
            X,Y,A,B=e(x*k),e(y*k),e(a*k),e(b*k)
            A=min(A,W-X);B=min(B,H-Y)
            loop=',loop=loop=1:size=120:start=0,setpts=N/30/TB' if s in SHORT else ''
            f.append(f'[{i}:v]fps=30,scale={A}:{B}:flags=lanczos,setsar=1{loop}[v{i}]')
            cells.append(dict(slug=s,x=x,y=y,w=a,h=b,uv=[X/W,Y/H,A/W,B/H]))
        f.append(f'color=c=black:s={W}x{H}:r=30:d=8[b0]')
        for i,c in enumerate(cells): f.append(f'[b{i}][v{i}]overlay={round(c["uv"][0]*W)}:{round(c["uv"][1]*H)}:eof_action=repeat[b{i+1}]')
        args+=['-filter_complex',';'.join(f),'-map',f'[b{len(cells)}]','-t','8','-an','-c:v','libx264','-profile:v','high','-pix_fmt','yuv420p','-crf','26','-maxrate','3M','-bufsize','6M','-preset','slow','-g','60','-movflags','+faststart',f'{OUT}/stack-{n}.mp4']
        subprocess.run(args,check=True)
        subprocess.run(['ffmpeg','-v','error','-y','-ss','3','-i',f'{OUT}/stack-{n}.mp4','-frames:v','1','-q:v','3',f'{OUT}/stack-{n}.jpg'],check=True)
