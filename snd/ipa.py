# ipa.py <lang> [folder] : what sounds are really in each clip (phoneme recogniser, no word guessing), plus level and cut-off checks.
import json,sys,os,subprocess,numpy as np,torch
from transformers import AutoModelForCTC,Wav2Vec2FeatureExtractor
from huggingface_hub import hf_hub_download
lang=sys.argv[1]; O=sys.argv[2] if len(sys.argv)>2 else 'clips'
M='facebook/wav2vec2-lv-60-espeak-cv-ft'
fe=Wav2Vec2FeatureExtractor.from_pretrained(M); net=AutoModelForCTC.from_pretrained(M).eval(); torch.set_num_threads(4)
V={v:k for k,v in json.load(open(hf_hub_download(M,'vocab.json'),encoding='utf-8')).items()}
rows=[r for r in json.load(open(f'{O}/list.json',encoding='utf-8')) if r['lang']==lang and (len(sys.argv)<4 or any(os.path.basename(r['file']).startswith(p) for p in sys.argv[3].split(',')))]; out=[]
for r in rows:
    a=np.frombuffer(subprocess.check_output(['ffmpeg','-v','error','-i',r['file'],'-f','f32le','-ac','1','-ar','16000','-']),dtype=np.float32)
    db=lambda x:20*np.log10(max(np.sqrt(np.mean(x**2)),1e-6)) if len(x) else -120
    n=480; e=[db(a[i:i+n]) for i in range(0,len(a),n)]; loud=max(e)
    on=[i for i,v in enumerate(e) if v>loud-30]; r['lead']=on[0]*.03; r['tail']=(len(e)-1-on[-1])*.03; r['start_db']=round(e[0]-loud); r['end_db']=round(e[-1]-loud); r['peak']=round(float(20*np.log10(np.abs(a).max()+1e-9)),1); r['loud']=round(float(loud),1)
    x=np.concatenate([np.zeros(4800,np.float32),a,np.zeros(4800,np.float32)])
    with torch.no_grad(): ids=net(fe(x,sampling_rate=16000,return_tensors='pt').input_values).logits[0].argmax(-1).tolist()
    p=[V[i] for k,i in enumerate(ids) if (k==0 or ids[k-1]!=i)]; r['ipa']=' '.join(q for q in p if not q.startswith('<') and q!='|'); out.append(r); print(os.path.basename(r['file'])[:-4],'|',r['text'],'|',r['ipa'],flush=True)
json.dump(out,open(f'{O}/ipa-{lang}.json','w',encoding='utf-8'),ensure_ascii=False,indent=1)
