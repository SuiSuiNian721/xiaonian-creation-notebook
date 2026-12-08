import { identifier } from './contracts.mjs';

// The host owns the connection and closes it only after SkinService.close().
// Keep the original table layout so existing workbench records need no migration.
export class SqliteSkinRepository {
  constructor(db){
    this.db=db;
    db.exec('CREATE TABLE IF NOT EXISTS mc_skin_uploads(id TEXT PRIMARY KEY,payload TEXT NOT NULL);CREATE TABLE IF NOT EXISTS mc_skin_jobs(id TEXT PRIMARY KEY,request_id TEXT NOT NULL UNIQUE,payload TEXT NOT NULL);');
  }
  listJobs(){return this.db.prepare('SELECT payload FROM mc_skin_jobs ORDER BY rowid DESC').all().map(row=>JSON.parse(row.payload));}
  getJob(id){const row=this.db.prepare('SELECT payload FROM mc_skin_jobs WHERE id=?').get(identifier(id));return row?JSON.parse(row.payload):null;}
  findRequest(requestId){const row=this.db.prepare('SELECT payload FROM mc_skin_jobs WHERE request_id=?').get(requestId);return row?JSON.parse(row.payload):null;}
  insertJob(job){this.db.prepare('INSERT INTO mc_skin_jobs(id,request_id,payload) VALUES(?,?,?)').run(job.id,job.requestId,JSON.stringify(job));}
  saveJob(job){this.db.prepare('UPDATE mc_skin_jobs SET payload=? WHERE id=?').run(JSON.stringify(job),job.id);}
  getUpload(id){const row=this.db.prepare('SELECT payload FROM mc_skin_uploads WHERE id=?').get(identifier(id));return row?JSON.parse(row.payload):null;}
  insertUpload(upload){this.db.prepare('INSERT INTO mc_skin_uploads(id,payload) VALUES(?,?)').run(upload.id,JSON.stringify(upload));}
}
