export type CsvContact={name:string;phone:string;email:string;contactType:"customer"|"vendor";company:string;city:string;notes:string;callConsentAt:number|null;callConsentEvidence:string;row:number};
export type CsvPreview={contacts:CsvContact[];errors:{row:number;message:string}[];duplicates:number;eligible:number};
export const VOICE_CSV_HEADER="name,phone,email,contact_type,company,city,notes,call_consent_at,call_consent_evidence";

export function parseVoiceCsv(text:string,now=Date.now()):CsvPreview {
  if(text.length>512000)throw Error("Use a CSV under 500 KB with at most 500 contacts.");
  const rows:string[][]=[];let cells:string[]=[],value="",quoted=false,closed=false;
  const src=text.replace(/^\uFEFF/,"");
  for(let i=0;i<=src.length;i++){
    const ch=src[i];
    if(ch==='"'){
      if(quoted&&src[i+1]==='"'){value+='"';i++;}
      else if(quoted){quoted=false;closed=true;}
      else if(value===""&&!closed)quoted=true;
      else throw Error("Invalid quoted CSV field.");
    }else if((ch===","||ch==="\n"||ch===undefined)&&!quoted){
      cells.push(value.replace(/\r$/,"").trim());value="";closed=false;
      if(ch!==","){if(cells.some(Boolean))rows.push(cells);cells=[];}
    }else if(ch!==undefined){if(closed&&!/\s/.test(ch))throw Error("Unexpected text after a quoted field.");value+=ch;}
  }
  if(quoted)throw Error("Close the quoted CSV field.");
  if(rows.length<2||rows.length>501)throw Error("Add a header and between 1 and 500 contacts.");
  const header=rows.shift()!.map(v=>v.toLowerCase()),allowed=VOICE_CSV_HEADER.split(",");
  if(new Set(header).size!==header.length||!["name","phone"].every(v=>header.includes(v))||header.some(v=>!allowed.includes(v)))throw Error(`Use these columns: ${VOICE_CSV_HEADER}. Only name and phone are required.`);
  const contacts:CsvContact[]=[],errors:CsvPreview["errors"]=[],seen=new Set<string>();let duplicates=0;
  rows.forEach((cells,i)=>{
    const row=i+2;
    try{
      if(cells.length!==header.length)throw Error("Column count does not match the header.");
      const c=Object.fromEntries(header.map((key,n)=>[key,cells[n]]));
      let phone=c.phone.replace(/[\s()\-]/g,"");if(/^\d{10}$/.test(phone))phone="+91"+phone;else if(/^91\d{10}$/.test(phone))phone="+"+phone;
      if(!/^\+[1-9]\d{7,14}$/.test(phone))throw Error("Use a valid international phone number or a 10-digit Indian number.");
      if(c.name.length<2||c.name.length>100)throw Error("Name must contain 2–100 characters.");
      const email=(c.email||"").toLowerCase();if(email&&(email.length>254||!/^\S+@\S+\.\S+$/.test(email)))throw Error("Invalid email address.");
      const kind=(c.contact_type||"customer").toLowerCase();if(!["customer","vendor"].includes(kind))throw Error("contact_type must be customer or vendor.");
      if((c.company||"").length>160||(c.city||"").length>100||(c.notes||"").length>2000||(c.call_consent_evidence||"").length>1500)throw Error("A contact field is too long.");
      const stamp=c.call_consent_at||"",evidence=c.call_consent_evidence||"";let consent:number|null=null;
      if(stamp){consent=Date.parse(stamp);if(!/(Z|[+-]\d{2}:\d{2})$/.test(stamp)||!Number.isFinite(consent)||consent>now||consent<now-30*86400000||evidence.length<15)throw Error("AI-call permission needs a time with timezone within the last 30 days and its source/wording.");}
      else if(evidence)throw Error("Add the permission time, or clear the evidence field.");
      if(seen.has(phone)){duplicates++;return;}seen.add(phone);
      contacts.push({name:c.name,phone,email,contactType:kind as CsvContact["contactType"],company:c.company||"",city:c.city||"",notes:c.notes||"",callConsentAt:consent,callConsentEvidence:evidence,row});
    }catch(error){errors.push({row,message:error instanceof Error?error.message:"Invalid contact."});}
  });
  return {contacts,errors,duplicates,eligible:contacts.filter(c=>c.callConsentAt).length};
}
