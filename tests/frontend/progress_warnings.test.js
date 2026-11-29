// Export progress messages that start with "Warning:" (album gain skipped, ReplayGain tags
// incomplete, album description unavailable) are replaced by the next message within moments.
// Each one is shown as a sticky warning toast once per export run: live, from the job's own
// `warnings` list on completion / failure (WebSocket and polling), and for a recording that is
// not open.  saveExportDefault never writes undefined into config.
const fs=require('fs'), assert=require('assert'), path=require('path');
const src=fs.readFileSync(path.join(__dirname,'..','..','backend','static','app.js'),'utf8');
global.document={addEventListener(){},getElementById(){return null;}}; global.window=global; global.WaveSurfer={};
const vinylApp=new Function(src+';return vinylApp;')();

const mk=()=>{ const a=vinylApp(); a.toasts_=[]; a.notify=(m,o)=>{a.toasts_.push({m,o});};
  a.currentFileId='f'; a.currentFile={};
  a.uploadedFiles=[{id:'f',filename:'Side A.wav',status:'processing'},{id:'g',filename:'Side B.wav',status:'processing'}];
  a.persistWorkspaces=()=>{}; return a; };
const progress=(a,message,fileId='f',runId='r1')=>a.handleWebSocketMessage({type:'progress',file_id:fileId,run_id:runId,progress:0.5,message});
const complete=(a,warnings,fileId='f',runId='r1')=>a.handleWebSocketMessage({type:'complete',file_id:fileId,run_id:runId,tracks:['A1.flac'],warnings});
const ALBUM='Warning: could not measure album loudness - album gain skipped';
const REPLAY='Warning: ReplayGain album tags skipped (album loudness could not be measured)';
const warningToasts=a=>a.toasts_.filter(t=>t.o&&t.o.type==='warning');

let finished=false;
process.on('exit',()=>{ if(!finished){ console.error('progress warnings test did not finish'); process.exitCode=1; } });
const quiet=console.log; console.log=()=>{};

(async()=>{
  // a warning toasts once, sticky (warning type); a normal message does not; repeats do not toast again
  { const a=mk(); a._activeExportFileId='f';
    progress(a,'Processing track 1/3...'); assert.strictEqual(a.toasts_.length,0);
    progress(a,ALBUM);
    assert.strictEqual(a.toasts_.length,1); assert.strictEqual(a.toasts_[0].o.type,'warning');
    assert.ok(/album gain skipped/.test(a.toasts_[0].m) && !a.toasts_[0].m.startsWith('Warning:'));
    progress(a,ALBUM); a.surfaceProgressWarning('f',ALBUM,'r1');
    assert.strictEqual(a.toasts_.length,1);
    progress(a,'Warning: ReplayGain track tags missing for 1 of 6 files');
    assert.strictEqual(a.toasts_.length,2);
  }
  // a warning replaced by later messages still toasts from the completion, once
  { const a=mk(); a._activeExportFileId='f';
    progress(a,'Processing track 1/3...'); progress(a,'Complete!');
    complete(a,[ALBUM,REPLAY]); assert.strictEqual(warningToasts(a).length,2);
    complete(a,[ALBUM,REPLAY]); assert.strictEqual(warningToasts(a).length,2);
  }
  // a warning for a recording that is not open toasts, naming it
  { const a=mk(); a._activeExportFileId='g';
    progress(a,REPLAY,'g');
    assert.ok(a.toasts_[0].m.startsWith('Side B.wav: ReplayGain album tags skipped'),a.toasts_[0].m);
    progress(a,ALBUM); assert.ok(a.toasts_[1].m.startsWith('could not measure'),a.toasts_[1].m);
  }
  // runs are told apart by run_id: a tab that did not start the second run still toasts its warning
  { const a=mk();
    progress(a,REPLAY,'g','run-1'); progress(a,REPLAY,'g','run-1'); complete(a,[REPLAY],'g','run-1');
    assert.strictEqual(a.toasts_.length,1,'the same run: once');
    progress(a,REPLAY,'g','run-2'); progress(a,REPLAY,'g','run-2');
    assert.strictEqual(a.toasts_.length,2,'a later run repeating the text toasts again');
  }
  // a failed export reports its warnings; a detection error does not
  { const a=mk(); a._activeExportFileId='f';
    a.handleWebSocketMessage({type:'error',file_id:'f',run_id:'r',message:'Processing failed: boom',recoverable:false,warnings:[REPLAY]});
    assert.strictEqual(warningToasts(a).length,1);
    a.handleWebSocketMessage({type:'error',file_id:'f',message:'detection failed',recoverable:true,warnings:[ALBUM]});
    assert.strictEqual(warningToasts(a).length,1);
  }
  // a recording this tab does not list is named from the job's own filename
  { const a=mk();
    complete(a,[ALBUM],'zzz','r'); a.handleWebSocketMessage({type:'complete',file_id:'zzz',run_id:'r2',filename:'Other tab.wav',warnings:[ALBUM],tracks:[]});
    assert.ok(a.toasts_.some(t=>t.m.startsWith('Other tab.wav: ')),JSON.stringify(a.toasts_));
  }
  // polling: the job's list delivers a warning that was overwritten before any poll saw it
  { const a=mk(); a.isProcessing=true; a._activeExportFileId='f';
    const reply={status:'processing',file_id:'f',run_id:'r1',progress:0.9,message:'Processing track 3/3...',warnings:[REPLAY]};
    global.fetch=async()=>({ok:true,status:200,json:async()=>reply});
    a.startProcessPolling('f','f');
    await new Promise(r=>setTimeout(r,1700));
    a.stopProcessPolling();
    assert.strictEqual(warningToasts(a).length,1);
    assert.ok(/ReplayGain album tags skipped/.test(a.toasts_[0].m));
  }
  // a removed file's dedupe record goes with it
  { const a=mk();
    progress(a,ALBUM,'g'); assert.ok(a._progressWarnings.g);
    global.fetch=async()=>({ok:true,status:200,json:async()=>({})});
    a.pendingRemovals={g:{file:a.uploadedFiles[1],order:['f','g'],committed:false,toastId:null}};
    await a.commitRemoval('g');
    assert.strictEqual(a._progressWarnings.g,undefined);
  }
  // saveExportDefault: a reply that lacks a field keeps the current value
  { const a=mk(); a.config.album_gain=true; a.config.replaygain=false;
    global.fetch=async()=>({ok:true,json:async()=>({rumble_filter:true,declick:'light'})});
    await a.saveExportDefault({rumble_filter:true});
    assert.strictEqual(a.config.rumble_filter,true);
    assert.strictEqual(a.config.album_gain,true); assert.strictEqual(a.config.replaygain,false);
  }
  finished=true;
  console.log=quiet;
  console.log('progress warnings ok');
})().catch(error=>{console.log=quiet;console.error(error);process.exit(1);});
