import test from "node:test";
import assert from "node:assert/strict";
import {reviewStage,officeRights,officeBranchIds,reviewDecisionBlock,invoiceReviewBlock,isInvoiceStatusEditable,sameVersion,safePhotoPath,safeSignatureData} from "../lib/service/office-review.ts";

test("completion status, not the completed job marker, determines the review queue",()=>{
 assert.equal(reviewStage("submitted","completed","ready"),"review");
 assert.equal(reviewStage("approved","completed","ready"),"invoice_ready");
 assert.equal(reviewStage("approved","completed","draft"),"approved_other");
 assert.equal(reviewStage("rejected","in_progress","not_ready"),"correction");
 assert.equal(reviewStage("draft","completed","ready"),"unknown");
});
test("read-only users may inspect but never decide or invoice; technicians are excluded",()=>{
 assert.deepEqual(officeRights("read_only",["jobs.edit","invoices.view","invoices.manage"],"company"),{canReview:true,canDecide:false,canInvoice:false});
 assert.deepEqual(officeRights("technician",["jobs.edit","invoices.manage"],"company"),{canReview:false,canDecide:false,canInvoice:false});
 assert.deepEqual(officeRights("administrator",[],"own_jobs"),{canReview:false,canDecide:false,canInvoice:false});
 assert.deepEqual(officeRights("service_manager",[],"company"),{canReview:true,canDecide:true,canInvoice:true});
});
test("selected depot never expands the allowed scope",()=>{
 assert.deepEqual(officeBranchIds("a",["a","b"]),["a"]);
 assert.deepEqual(officeBranchIds("c",["a","b"]),[]);
 assert.deepEqual(officeBranchIds(null,["a","a","b",""]),["a","b"]);
});
test("only an unchanged submitted completed job without invoice or running timers may be decided",()=>{
 const state={completion:"submitted",job:"completed",invoice:"not_ready",hasInvoice:false,runningLabour:false};
 assert.equal(reviewDecisionBlock(state),"");
 for(const patch of [{completion:"approved"},{completion:"rejected"},{job:"in_progress"},{invoice:"sent"},{hasInvoice:true},{runningLabour:true}])
 assert.notEqual(reviewDecisionBlock({...state,...patch}),"");
});
test("only approved technician submissions or verified absent submissions may be invoiced",()=>{
 assert.equal(invoiceReviewBlock(null),"");
 assert.equal(invoiceReviewBlock("approved"),"");
 for(const value of [undefined,"","submitted","draft","rejected","unknown"])assert.notEqual(invoiceReviewBlock(value),"");
 assert.equal(isInvoiceStatusEditable("ready"),true);
 assert.equal(isInvoiceStatusEditable("draft"),false);
});
test("versions must match exactly, including fractions of a second",()=>{
 const version="2026-12-22T09:00:00.123456Z";
 assert.equal(sameVersion(version,version),true);
 assert.equal(sameVersion(version,"2026-12-22T09:00:00.123457Z"),false);
 assert.equal(sameVersion(null,null),false);
 assert.equal(sameVersion("bad","bad"),false);
});
test("photo signing is limited to the authorised job namespace and image-only signature data",()=>{
 assert.equal(safePhotoPath("company/job/photo.jpg","company","job"),true);
 for(const path of ["other/job/photo.jpg","company/other/photo.jpg","company/job/../photo.jpg","company/job/%2e%2e","company/job/..","company/job/","company/job/photo.jpg?token=1"])assert.equal(safePhotoPath(path,"company","job"),false);
 assert.equal(safeSignatureData("data:image/png;base64,aGVsbG8="),"data:image/png;base64,aGVsbG8=");
 for(const value of ["data:image/svg+xml;base64,abc","https://example.com/image.png","javascript:alert(1)",null])assert.equal(safeSignatureData(value),"");
});
