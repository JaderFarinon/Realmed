// Route around every shape instead of drawing long return arrows through other steps.
function route(nodes, a, b, width, height) {
 if(a===b) return { anchors:'exitX=1;exitY=0.25;entryX=1;entryY=0.75;', points:[[a.x+a.w+25,a.y+a.h/4],[a.x+a.w+25,a.y+a.h*0.75]] }
 const step=10, W=Math.ceil(width/step)+1,H=Math.ceil(height/step)+1, blocked=new Uint8Array(W*H)
 for(const n of nodes)for(let y=Math.max(0,Math.ceil((n.y-4)/step));y<=Math.min(H-1,Math.floor((n.y+n.h+4)/step));y++)for(let x=Math.max(0,Math.ceil((n.x-4)/step));x<=Math.min(W-1,Math.floor((n.x+n.w+4)/step));x++)blocked[y*W+x]=1
 const port=(n,side)=>side==='N'?[n.x+n.w/2,n.y]:side==='S'?[n.x+n.w/2,n.y+n.h]:side==='E'?[n.x+n.w,n.y+n.h/2]:[n.x,n.y+n.h/2]
 let from,to
 if(a.col===b.col) {from=b.row>a.row?'S':'W';to=b.row>a.row?'N':'W'}else{from=b.col>a.col?'E':'W';to=b.col>a.col?'W':'E'}
 const vector={N:[0,-1],S:[0,1],E:[1,0],W:[-1,0]}, anchor={N:[0.5,0],S:[0.5,1],E:[1,0.5],W:[0,0.5]}
 const pa=port(a,from),pb=port(b,to),sa=pa.map((v,i)=>Math.round((v+vector[from][i]*8)/step)),sb=pb.map((v,i)=>Math.round((v+vector[to][i]*8)/step))
 const start=sa[1]*W+sa[0],end=sb[1]*W+sb[0],parents=new Int32Array(W*H).fill(-1),queue=new Int32Array(W*H)
 blocked[start]=0;blocked[end]=0;parents[start]=start;let head=0,tail=1;queue[0]=start
 while(head<tail&&parents[end]===-1){const key=queue[head++],x=key%W,y=Math.floor(key/W),dx=Math.sign(sb[0]-x)||1,dy=Math.sign(sb[1]-y)||1
  for(const [xx,yy]of [[x+dx,y],[x,y+dy],[x-dx,y],[x,y-dy]]){if(xx<2||xx>=W-2||yy<16||yy>=H-2)continue;const n=yy*W+xx;if(parents[n]!==-1||blocked[n])continue;parents[n]=key;queue[tail++]=n}
 }
 if(parents[end]===-1)throw Error(`Cannot route ${a.key} -> ${b.key}`)
 const chain=[];for(let key=end;;key=parents[key]){chain.push([key%W*step,Math.floor(key/W)*step]);if(key===start)break}chain.reverse()
 const points=[]
 for(let i=0;i<chain.length;i++){const prev=chain[i-1],p=chain[i],next=chain[i+1];if(!prev||!next||(p[0]-prev[0])*(next[1]-p[1])!==(p[1]-prev[1])*(next[0]-p[0]))points.push(p)}
 return {anchors:`exitX=${anchor[from][0]};exitY=${anchor[from][1]};entryX=${anchor[to][0]};entryY=${anchor[to][1]};`,points}
}
module.exports = { route }
