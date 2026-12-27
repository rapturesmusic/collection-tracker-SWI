// EAN-13 / UPC-A validation + camera scanning (BarcodeDetector where available).
export function validBarcode(code){
  code = String(code).replace(/\D/g,'');
  if(code.length===12) code='0'+code;
  if(code.length!==13) return null;
  let sum=0; for(let i=0;i<12;i++) sum += +code[i] * (i%2?3:1);
  return (10-(sum%10))%10 === +code[12] ? code.replace(/^0/,'') : null;
}
export async function scanWithCamera(video, onCode){
  if(!('BarcodeDetector' in window)) throw new Error('Camera barcode detection is not available in this browser — type the digits or upload a photo.');
  const det = new BarcodeDetector({formats:['ean_13','upc_a']});
  const stream = await navigator.mediaDevices.getUserMedia({video:{facingMode:'environment'}});
  video.srcObject = stream; await video.play();
  let stopped=false;
  const loop = async()=>{ if(stopped) return;
    try{ const codes = await det.detect(video);
      for(const c of codes){ const v=validBarcode(c.rawValue); if(v){ stop(); onCode(v); return; } } }catch{}
    requestAnimationFrame(loop); };
  loop();
  function stop(){ stopped=true; stream.getTracks().forEach(t=>t.stop()); }
  return stop;
}
export async function scanPhoto(file){
  if(!('BarcodeDetector' in window)) throw new Error('Photo barcode detection is not available in this browser — type the digits.');
  const bmp = await createImageBitmap(file);
  const det = new BarcodeDetector({formats:['ean_13','upc_a']});
  for(const c of await det.detect(bmp)){ const v=validBarcode(c.rawValue); if(v) return v; }
  throw new Error('No valid barcode found in that photo.');
}
