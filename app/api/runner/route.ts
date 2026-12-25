import { runtimeConfig } from "@/db/connection";
import { hashValue } from "@/lib/enquiries";
import { endpoint, HttpError, reply } from "@/lib/operations-access";
import { runAll } from "@/lib/runner";

export const POST=(request:Request)=>endpoint(async()=>{
  const expected=runtimeConfig().ORBIT_RUNNER_TOKEN;
  const supplied=request.headers.get("authorization")?.replace(/^Bearer /,"")||"";
  if(!expected||expected.length<32||supplied.length>256||await hashValue(expected)!==await hashValue(supplied))throw new HttpError(401,"Runner authorization required.");
  const result=await runAll();
  return reply(result,result.failed.length?503:200);
});
