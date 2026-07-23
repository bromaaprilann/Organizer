const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, '..', 'data');
const PROJECTS_DIR = path.join(DATA_DIR, 'projects');

function ensureDirs() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(PROJECTS_DIR)) fs.mkdirSync(PROJECTS_DIR, { recursive: true });
}

function filePath(name) {
  return path.join(DATA_DIR, name);
}

function readJSON(name, fallback) {
  ensureDirs();
  const fp = filePath(name);
  if (!fs.existsSync(fp)) return fallback;
  try {
    const raw = fs.readFileSync(fp, 'utf8');
    if (!raw.trim()) return fallback;
    return JSON.parse(raw);
  } catch (e) {
    console.error(`Failed reading ${name}, using fallback:`, e.message);
    return fallback;
  }
}

function writeJSON(name, data) {
  ensureDirs();
  const fp = filePath(name);
  const tmp = fp + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmp, fp);
}

function projectFile(projectId) {
  return path.join('projects', `${projectId}.json`);
}

function readProject(projectId) {
  return readJSON(projectFile(projectId), null);
}

function writeProject(projectId, data) {
  writeJSON(projectFile(projectId), data);
}

function deleteProjectFile(projectId) {
  ensureDirs();
  const fp = filePath(projectFile(projectId));
  if (fs.existsSync(fp)) fs.unlinkSync(fp);
}

function listProjectFiles() {
  ensureDirs();
  if (!fs.existsSync(PROJECTS_DIR)) return [];
  return fs.readdirSync(PROJECTS_DIR).filter(f => f.endsWith('.json'));
}

module.exports = {
  DATA_DIR,
  ensureDirs,
  readJSON,
  writeJSON,
  readProject,
  writeProject,
  deleteProjectFile,
  listProjectFiles,
};
