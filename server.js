// =====================================================
//                IMPORTS ET CONFIG DE BASE
// =====================================================
const express = require('express');
const bodyParser = require('body-parser');
const path = require('path');
const session = require('express-session');
const mysql = require('mysql2');
const bcrypt = require('bcrypt');


// Créer l’application
const app = express();

// =====================================================
//                MIDDLEWARES GLOBAUX
// =====================================================
app.use(bodyParser.urlencoded({ extended: false }));
app.use(express.json());
app.use(express.static("public"));
app.use(express.static(path.join(__dirname, 'views')));
app.use(
  session({
    secret: 'secret123',
    resave: false,
    saveUninitialized: true,
    cookie: { secure: false },
  })
);
// =====================================================
//                MIDDLEWARE D'AUTHENTIFICATION
// =====================================================
function auth(req, res, next) {
  if (!req.session.user) {
    return res.status(401).json({ success: false, message: "Non connecté" });
  }
  req.userId = req.session.user.id; // récupère l'id de l'utilisateur connecté
  next();
}

// =====================================================
//                CONNEXION MYSQL (Promise)
// =====================================================
const db = mysql.createConnection({
  host: "localhost",
  user: "root",
  password: "",
  database: "universite",
});

const dbPromise = db.promise();

db.connect((err) => {
  if (err) {
    console.error("❌ Erreur connexion MySQL :", err);
  } else {
    console.log("📡 Connecté à MySQL");
  }
});


// =====================================================
//                MIDDLEWARE DE PROTECTION
// =====================================================
const protect = (role) => (req, res, next) => {
  if (!req.session.user) return res.redirect('/');
  if (role && req.session.user.role !== role) return res.redirect('/');
  next();
};



// =====================================================
//                PAGE DE CONNEXION
// =====================================================
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public/login.html'));
});

// =====================================================
//                AUTHENTIFICATION
// =====================================================
app.post('/login', (req, res) => {
  const { email, password } = req.body;
  const sql = 'SELECT * FROM Utilisateur WHERE email = ? AND mdp_hash = ?';

  db.query(sql, [email, password], (err, results) => {
    if (err) throw err;

    if (results.length > 0) {
      const user = results[0];
      req.session.user = user;

      switch (user.role) {
        case 'etudiant':
          return res.redirect('/dashboard-etudiant');
        case 'enseignant':
          return res.redirect('/dashboard-enseignant');
        case 'admin':
          return res.redirect('/dashboard-admin');
        case 'chef':
          return res.redirect('/dashboard-chef');
        default:
          return res.redirect('/');
      }
    } else {
      res.send('<h2>Email ou mot de passe incorrect</h2><a href="/">Retour</a>');
    }
  });
});

// =====================================================
//                DASHBOARDS
// =====================================================
app.get('/dashboard-etudiant', protect('etudiant'), (req, res) => {
  res.sendFile(path.join(__dirname, 'views/dashboard-etudiant.html'));
});
app.get('/dashboard-enseignant', protect('enseignant'), (req, res) => {
  res.sendFile(path.join(__dirname, 'views/dashboard-enseignant.html'));
});
app.get('/dashboard-admin', protect('admin'), (req, res) => {
  res.sendFile(path.join(__dirname, 'views/dashboard-admin.html'));
});
app.get('/dashboard-chef', protect('chef'), (req, res) => {
  res.sendFile(path.join(__dirname, 'views/dashboard-chef.html'));
});
app.get('/informatique-admin', (req, res) => {
  res.sendFile(path.join(__dirname, 'views', 'informatique-admin.html'));
});

// =====================================================
//                PROFIL ÉTUDIANT
// =====================================================
app.get('/profil', protect('etudiant'), (req, res) => {
  res.sendFile(path.join(__dirname, 'views/profil-etudiant.html'));
});

app.get('/api/profil', protect('etudiant'), (req, res) => {
  const userId = req.session.user.id;
  const sql = `
    SELECT u.nom, u.prenom, u.email, u.role, u.login,
           d.nom AS departement
    FROM Utilisateur u
    LEFT JOIN Departement d ON u.id_departement = d.id
    WHERE u.id = ?
  `;
  db.query(sql, [userId], (err, results) => {
    if (err) return res.status(500).json({ error: err.message });
    if (results.length === 0)
      return res.status(404).json({ error: 'Utilisateur non trouvé' });
    res.json(results[0]);
  });
});

// =====================================================
//                PAGE NOTIFICATIONS ÉTUDIANT
// =====================================================
app.get('/notifications', protect('etudiant'), (req, res) => {
  res.sendFile(path.join(__dirname, 'views/notifications-etudiant.html'));
});

// =====================================================
//                API NOTIFICATIONS ÉTUDIANT
// =====================================================
app.get('/api/notifications', protect('etudiant'), async (req, res) => {
  const userId = req.session.user.id;

  try {
    const [results] = await dbPromise.query(
      `
      SELECT 
        m.id, 
        m.contenu, 
        m.date AS date_envoi,
        u.nom AS expediteur_nom, 
        u.prenom AS expediteur_prenom
      FROM Message m
      JOIN Utilisateur u ON u.id = m.id_expediteur
      WHERE m.id_destinataire = ?
      ORDER BY m.date DESC
      `,
      [userId]
    );

    const formatted = results.map((r) => ({
      id: r.id,
      expediteur_nom: r.expediteur_nom,
      expediteur_prenom: r.expediteur_prenom,
      contenu: r.contenu,
      date: r.date_envoi,
    }));

    res.json(formatted);
  } catch (err) {
    console.error('❌ Erreur récupération notifications:', err);
    res.status(500).json({ error: err.message });
  }
});

// =====================================================
//                MESSAGERIE ÉTUDIANT
// =====================================================
app.get('/messagerie', protect('etudiant'), (req, res) => {
  res.sendFile(path.join(__dirname, 'views/messagerie-etudiant.html'));
});

// 🔹 API : Récupérer le chef du même département
app.get('/api/chef-departement', protect('etudiant'), async (req, res) => {
  try {
    const etudiantId = req.session.user.id;

    const [etudiant] = await dbPromise.query(
      'SELECT id_departement FROM Utilisateur WHERE id = ?',
      [etudiantId]
    );
    if (etudiant.length === 0)
      return res.status(404).json({ error: 'Étudiant introuvable' });

    const id_departement = etudiant[0].id_departement;

    const [chef] = await dbPromise.query(
      'SELECT id, nom, prenom FROM Utilisateur WHERE role = "chef" AND id_departement = ? LIMIT 1',
      [id_departement]
    );

    if (chef.length === 0)
      return res.status(404).json({ error: 'Aucun chef trouvé pour ce département' });

    res.json({ success: true, chef: chef[0] });
  } catch (err) {
    console.error('Erreur chef-departement:', err);
    res.status(500).json({ error: err.message });
  }
});

// 🔹 API : Envoyer un message vers le chef
app.post('/api/envoyer-message', protect('etudiant'), async (req, res) => {
  const id_expediteur = req.session.user.id;
  const { contenu } = req.body;

  if (!contenu || contenu.trim() === '') {
    return res.status(400).json({ error: 'Contenu du message vide' });
  }

  try {
    const [etudiant] = await dbPromise.query(
      'SELECT id_departement FROM Utilisateur WHERE id = ?',
      [id_expediteur]
    );
    if (etudiant.length === 0)
      return res.status(404).json({ error: 'Étudiant introuvable' });

    const id_departement = etudiant[0].id_departement;

    const [chef] = await dbPromise.query(
      'SELECT id FROM Utilisateur WHERE role = "chef" AND id_departement = ? LIMIT 1',
      [id_departement]
    );
    if (chef.length === 0)
      return res.status(404).json({ error: 'Chef introuvable' });

    const id_destinataire = chef[0].id;

    await dbPromise.query(
      'INSERT INTO Message (id_expediteur, id_destinataire, contenu, date) VALUES (?, ?, ?, NOW())',
      [id_expediteur, id_destinataire, contenu]
    );

    res.json({ success: true, message: 'Message envoyé avec succès !' });
  } catch (err) {
    console.error('Erreur envoi message:', err);
    res.status(500).json({ error: err.message });
  }
});

// -------------------- MESSAGERIE CHEF --------------------
app.get('/api/chef/:chefId/contacts', (req, res) => {
  const chefId = req.params.chefId;
  db.query('SELECT id_departement FROM Utilisateur WHERE id = ? AND role = "chef"', [chefId], (err, chefRes) => {
    if (err) return res.status(500).json({ error: 'Erreur serveur' });
    if (chefRes.length === 0) return res.status(404).json({ error: 'Chef non trouvé' });

    const idDept = chefRes[0].id_departement;
    const sql = `
      SELECT id, nom, prenom, role, email
      FROM Utilisateur
      WHERE id_departement = ? AND role IN ('etudiant', 'enseignant')
    `;
    db.query(sql, [idDept], (err2, contacts) => {
      if (err2) return res.status(500).json({ error: 'Erreur récupération contacts' });
      res.json(contacts);
    });
  });
});

app.get('/api/conversation/:chefId/:contactId', (req, res) => {
  const { chefId, contactId } = req.params;
  const sql = `
    SELECT id, id_expediteur, id_destinataire, contenu, date
    FROM Message
    WHERE (id_expediteur = ? AND id_destinataire = ?)
       OR (id_expediteur = ? AND id_destinataire = ?)
    ORDER BY date ASC
  `;
  db.query(sql, [chefId, contactId, contactId, chefId], (err, results) => {
    if (err) return res.status(500).json({ error: 'Erreur récupération messages' });
    res.json(results);
  });
});

app.post('/api/messages', (req, res) => {
  const { id_expediteur, id_destinataire, contenu } = req.body;
  if (!contenu.trim()) return res.status(400).json({ error: 'Message vide' });
  const sql = 'INSERT INTO Message (id_expediteur, id_destinataire, contenu, date) VALUES (?, ?, ?, NOW())';
  db.query(sql, [id_expediteur, id_destinataire, contenu], (err) => {
    if (err) return res.status(500).json({ error: 'Erreur envoi message' });
    res.json({ success: true });
  });
});
// -------------------- INFOS CHEF + PARAMÈTRES --------------------
// -------------------- INFOS CHEF + PARAMÈTRES --------------------
app.get('/api/chef', (req, res) => {
  if(!req.session.user || req.session.user.role !== 'chef')
    return res.status(401).json({ error: 'Non connecté ou pas chef' });

  const id = req.session.user.id;

  const sql = 'SELECT nom, prenom, email, login FROM utilisateur WHERE id=? AND role="chef"';
  db.query(sql, [id], (err, results) => {
    if(err) return res.status(500).json({ error: 'Erreur serveur' });
    if(results.length === 0) return res.status(404).json({ error: 'Chef non trouvé' });
    res.json(results[0]);
  });
});

app.put('/api/chef', (req, res) => {
  if(!req.session.user || req.session.user.role !== 'chef')
    return res.status(401).json({ error: 'Non connecté ou pas chef' });

  const id = req.session.user.id;
  const { nom, prenom, email, login, mdp_hash } = req.body;

  let sql = 'UPDATE utilisateur SET nom=?, prenom=?, email=?, login=?';
  const params = [nom, prenom, email, login];

  if(mdp_hash && mdp_hash.length > 0) {
    sql += ', mdp_hash=?';
    params.push(mdp_hash);
  }

  sql += ' WHERE id=? AND role="chef"';
  params.push(id);

  db.query(sql, params, (err) => {
    if(err) return res.status(500).json({ error: 'Erreur mise à jour' });

    // Mettre à jour la session également
    req.session.user.nom = nom;
    req.session.user.prenom = prenom;
    req.session.user.email = email;
    req.session.user.login = login;

    res.json({ message: 'Profil mis à jour avec succès ✅' });
  });
});


// -------------------- NOTIFICATIONS --------------------
// Récupérer les messages destinés au chef connecté
app.get('/api/messages/chef', (req, res) => {
  // Vérifier que l'utilisateur est connecté et est un chef
  if(!req.session.user || req.session.user.role !== 'chef') {
    return res.status(401).json({ error: 'Non connecté ou pas chef' });
  }

  const chefId = req.session.user.id;

  const query = `
    SELECT m.id, m.id_expediteur, m.id_destinataire, m.contenu, m.date,
           u.nom AS expediteur_nom, u.prenom AS expediteur_prenom
    FROM Message m
    JOIN Utilisateur u ON m.id_expediteur = u.id
    WHERE m.id_destinataire = ?
    ORDER BY m.date DESC
  `;

  db.query(query, [chefId], (err, results) => {
    if (err) return res.status(500).json({ error: 'Erreur serveur' });

    const formatted = results.map(m => ({
      id: m.id,
      expéditeur: `${m.expediteur_nom} ${m.expediteur_prenom}`,
      texte: m.contenu,
      date: m.date
    }));

    res.json(formatted);
  });
});

// Supprimer une notification
app.delete('/api/messages/:messageId', (req, res) => {
  const messageId = req.params.messageId;

  db.query('DELETE FROM Message WHERE id = ?', [messageId], (err) => {
    if (err) return res.status(500).json({ error: 'Erreur serveur' });
    res.json({ message: 'Notification supprimée avec succès' });
  });
});


// -------------------- SESSION / LOGOUT --------------------
// Récupérer le chef connecté
app.get('/api/me', (req, res) => {
  if (!req.session.user) return res.status(401).json({ error: 'Non connecté' });
  res.json(req.session.user);
});

// Contacts du département du chef
app.get('/api/chef/contacts', (req, res) => {
  const chef = req.session.user;
  if (!chef) return res.status(401).json({ error: 'Non connecté' });

  const sql = `
    SELECT id, nom, prenom, role, email
    FROM utilisateur
    WHERE id_departement = ? AND role IN ('etudiant','enseignant')
  `;
  db.query(sql, [chef.id_departement], (err, results) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json(results);
  });
});

// Conversation entre chef et contact
app.get('/api/conversation/:contactId', (req, res) => {
  const chef = req.session.user;
  const contactId = req.params.contactId;
  if (!chef) return res.status(401).json({ error: 'Non connecté' });

  const sql = `
    SELECT *
    FROM message
    WHERE (id_expediteur = ? AND id_destinataire = ?)
       OR (id_expediteur = ? AND id_destinataire = ?)
    ORDER BY date ASC
  `;
  db.query(sql, [chef.id, contactId, contactId, chef.id], (err, results) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json(results);
  });
});

// Envoi de message
app.post('/api/messages', (req, res) => {
  const chef = req.session.user;
  const { id_destinataire, contenu } = req.body;
  if (!chef) return res.status(401).json({ error: 'Non connecté' });
  if (!contenu || contenu.trim() === '') return res.status(400).json({ error: 'Message vide' });

  const sql = `
    INSERT INTO message (id_expediteur, id_destinataire, contenu, date)
    VALUES (?, ?, ?, NOW())
  `;
  db.query(sql, [chef.id, id_destinataire, contenu], (err) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json({ success: true });
  });
});

// ---------------------- GESTION DES ABSENCES ----------------------
app.get('/api/chef/:id/etudiants_absences', (req, res) => {
  const chefId = req.params.id;
  console.log(`🔹 Requête reçue pour chefId = ${chefId}`);

  const getDeptSql = `SELECT id_departement FROM utilisateur WHERE id = ? AND role = 'chef'`;
  db.query(getDeptSql, [chefId], (err, chefResult) => {
    if (err) {
      console.error("❌ Erreur MySQL (chef):", err);
      return res.status(500).json({ error: "Erreur MySQL lors de la récupération du chef" });
    }

    if (!chefResult || chefResult.length === 0) {
      console.log("⚠️ Aucun chef trouvé avec cet ID !");
      return res.status(404).json({ error: "Chef non trouvé" });
    }

    const departementId = chefResult[0].id_departement;
    console.log(`✅ Département du chef = ${departementId}`);

    // IMPORTANT : on ne compte que les absences non justifiées (statut = 'non_justifie')
    const sql = `
      SELECT u.id, u.nom, u.prenom, u.email,
             COUNT(a.id) AS nombre_absences
      FROM utilisateur u
      LEFT JOIN absence a ON u.id = a.id_etudiant AND a.statut = 'non_justifie'
      WHERE u.role = 'etudiant'
        AND u.id_departement = ?
      GROUP BY u.id
      HAVING nombre_absences BETWEEN 3 AND 4
      ORDER BY u.nom ASC
    `;

    console.log("🟢 Exécution de la requête absences pour le département :", departementId);
    db.query(sql, [departementId], (err, results) => {
      if (err) {
        console.error("❌ Erreur MySQL (requête absences):", err);
        return res.status(500).json({ error: "Erreur MySQL lors de la récupération des étudiants" });
      }

      console.log(`📊 ${results.length} étudiant(s) trouvé(s)`);
      res.json(results);
    });
  });
});
// ---------------------------------------------
// 🚀 Route : Absences et matières d’un étudiant
// ---------------------------------------------
app.get('/api/absences-etudiant/:id', (req, res) => {
  const idEtudiant = req.params.id;

  const sql = `
    SELECT m.nom AS nom_matiere,
           COUNT(CASE WHEN a.statut = 'non_justifie' THEN 1 END) AS absences_non_justifie
    FROM matiere m
    LEFT JOIN absence a ON a.id_etudiant = ? AND a.id_emploi IN (
        SELECT id FROM emploitemps WHERE id_matiere = m.id
    )
    WHERE m.id_etudiant = ?
    GROUP BY m.id
  `;

  db.query(sql, [idEtudiant, idEtudiant], (err, results) => {
    if(err){
      console.error("Erreur SQL :", err);
      return res.status(500).json({ error: 'Erreur serveur SQL' });
    }
    res.json(results);
  });
});

app.get('/notes', protect('etudiant'), (req, res) => {
  res.sendFile(path.join(__dirname, 'views/notes-etudiant.html'));
});
app.get('/api/notes', protect('etudiant'), (req, res) => {
  // Vérification de la session utilisateur
  if (!req.session || !req.session.user) {
    return res.status(401).json({ error: "Utilisateur non authentifié" });
  }

  const userId = req.session.user.id; // l'étudiant connecté
  const etudiantNom = req.session.user.nom + " " + req.session.user.prenom;

  // ✅ Requête : récupérer seulement les matières et notes de CET étudiant
  const query = `
    SELECT 
      m.nom AS matiere,
      n.note,
      n.date_note
    FROM matiere m
    JOIN note n ON n.id_matiere = m.id
    WHERE n.id_etudiant = ?
    ORDER BY m.nom ASC
  `;

  db.query(query, [userId], (err, results) => {
    if (err) {
      console.error("❌ Erreur SQL:", err.message);
      return res.status(500).json({ error: "Erreur interne du serveur" });
    }

    if (!results || results.length === 0) {
      console.log(`ℹ️ Aucune note trouvée pour l'étudiant ID: ${userId}`);
      return res.json({ matieres: [], moyenne_generale: 0, etudiant_nom: etudiantNom });
    }

    // ✅ Calcul moyenne
    const notes = results.map(r => parseFloat(r.note)).filter(n => !isNaN(n));
    const moyenne_generale = notes.length
      ? parseFloat((notes.reduce((a, b) => a + b, 0) / notes.length).toFixed(2))
      : 0;

    console.log(`✅ ${results.length} notes récupérées pour ${etudiantNom} (ID ${userId})`);
    res.json({
      matieres: results,
      moyenne_generale,
      etudiant_nom: etudiantNom
    });
  });
});
// Simuler chef connecté (à remplacer par login réel / session)
const chefConnecteId = 1; // id chef connecté

// Route pour récupérer info chef
app.get('/chef', (req,res)=>{
  db.query('SELECT * FROM utilisateur WHERE id=?', [chefConnecteId], (err,result)=>{
    if(err) return res.status(500).send(err);
    res.json(result[0]);
  });
});

// Niveaux d'un département
app.get('/niveaux/:id_departement', (req,res)=>{
  db.query('SELECT * FROM niveau WHERE id_departement=?', [req.params.id_departement], (err,result)=>{
    if(err) return res.status(500).send(err);
    res.json(result);
  });
});

// Enseignants d'un département
app.get('/enseignants/:id_departement', (req,res)=>{
  db.query('SELECT * FROM utilisateur WHERE role="enseignant" AND id_departement=?', [req.params.id_departement], (err,result)=>{
    if(err) return res.status(500).send(err);
    res.json(result);
  });
});

// Matières d'un département
app.get('/matieres/:id_departement', (req,res)=>{
  db.query('SELECT * FROM matiere WHERE id_departement=?', [req.params.id_departement], (err,result)=>{
    if(err) return res.status(500).send(err);
    res.json(result);
  });
});

// Salles
app.get('/salles', (req,res)=>{
  db.query('SELECT * FROM salle', (err,result)=>{
    if(err) return res.status(500).send(err);
    res.json(result);
  });
});
// ===============================
// ROUTE : LOGIN (POST) 
// ===============================
app.post("/login", (req, res) => {
  const { login, password } = req.body;
  if (!login || !password) return res.json({ success: false, message: "Champs manquants" });

  const sql = "SELECT * FROM utilisateur WHERE login = ? AND mdp_hash = ?";
  db.query(sql, [login, password], (err, results) => {
    if (err) return res.json({ success: false, message: err.message });
    if (results.length === 0) return res.json({ success: false, message: "Login ou mot de passe incorrect" });

    // Stocker utilisateur dans session
    req.session.user = results[0];
    return res.json({ success: true, user: results[0] });
  });
});

// ===============================
// ROUTE : INFO ENSEIGNANT CONNECTÉ
// ===============================
app.get("/api/enseignant/info", (req, res) => {
  if (!req.session.user) {
    return res.json({ success: false, message: "Non connecté" });
  }

  return res.json({
    success: true,
    enseignant: {
      nom: req.session.user.nom,
      prenom: req.session.user.prenom,
      email: req.session.user.email
    }
  });
});
// ===============================
// ROUTE : INFO ENSEIGNANT CONNECTÉ
// ===============================
app.get("/api/enseignant/info", (req, res) => {
  if (!req.session.user) return res.json({ success: false });
  res.json({ success: true, enseignant: req.session.user });
});

// ===============================
// ROUTE : MESSAGES DE L'UTILISATEUR CONNECTÉ
// ===============================
app.get("/api/enseignant/messages", (req, res) => {
  if (!req.session.user) return res.status(401).json({ success: false, message: "Non connecté" });

  const userId = req.session.user.id;

  const sql = `
    SELECT m.id, m.contenu, m.date, u.nom, u.prenom
    FROM message m
    JOIN utilisateur u ON u.id = m.id_expediteur
    WHERE m.id_destinataire = ?
    ORDER BY m.date DESC
  `;

  db.query(sql, [userId], (err, results) => {
    if (err) return res.status(500).json({ success: false, message: err.message });
    res.json({ success: true, messages: results });
  });
});
// ===============================
// Routes pour les paramètres
// ===============================

// 1️⃣ Récupérer infos utilisateur connecté
app.get("/api/enseignant/info", auth, (req, res) => {
  db.query(
    "SELECT id, nom, prenom, email, login FROM utilisateur WHERE id = ?",
    [req.userId],
    (err, result) => {
      if (err) return res.status(500).json({ success: false, message: err.message });
      if (result.length === 0) return res.status(404).json({ success: false, message: "Utilisateur introuvable" });
      res.json({ success: true, enseignant: result[0] });
    }
  );
});

// 2️⃣ Mettre à jour infos utilisateur
app.post("/api/enseignant/update", auth, async (req, res) => {
  const { nom, prenom, email, login, mdp } = req.body;

  const fields = [];
  const values = [];

  if (nom) { fields.push("nom = ?"); values.push(nom); }
  if (prenom) { fields.push("prenom = ?"); values.push(prenom); }
  if (email) { fields.push("email = ?"); values.push(email); }
  if (login) { fields.push("login = ?"); values.push(login); }

  if (mdp) {
    const hash = await bcrypt.hash(mdp, 10);
    fields.push("mdp_hash = ?");
    values.push(hash);
  }

  if (fields.length === 0) {
    return res.status(400).json({ success: false, message: "Aucune donnée à mettre à jour" });
  }

  values.push(req.userId); // WHERE id = ?

  const sql = `UPDATE utilisateur SET ${fields.join(", ")} WHERE id = ?`;

  db.query(sql, values, (err, result) => {
    if (err) return res.status(500).json({ success: false, message: err.sqlMessage || err.message });
    res.json({ success: true, message: "Informations mises à jour avec succès" });
  });
});
// -------------------- EMPLOIS DU TEMPS DE L'ENSEIGNANT --------------------
app.get('/api/emplois-enseignant', protect('enseignant'), (req, res) => {
  const enseignantId = req.session.user.id;

  const sql = `
    SELECT e.id, e.date, e.heure_debut, e.heure_fin,
           m.nom AS nom_matiere, g.nom AS nom_groupe, s.id AS id_specialite
    FROM emploitemps e
    JOIN matiere m ON e.id_matiere = m.id
    JOIN groupe g ON e.id_groupe = g.id
    JOIN niveau n ON g.id_niveau = n.id
    JOIN specialite s ON n.id_specialite = s.id
    WHERE e.id_enseignant = ?
    ORDER BY e.date, e.heure_debut
  `;

  db.query(sql, [enseignantId], (err, results) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json(results);
  });
});


// -------- API pour récupérer les départements --------
app.get('/api/departements', (req, res) => {
  db.query('SELECT * FROM departement', (err, results) => {
    if (err) return res.json({ success: false, err });
    res.json({ success: true, departements: results });
  });
});

// -------- API pour récupérer les niveaux selon département --------
app.get('/api/niveaux/:id_departement', (req, res) => {
  const id_departement = req.params.id_departement;
  db.query('SELECT * FROM niveau WHERE id_departement = ?', [id_departement], (err, results) => {
    if (err) return res.json({ success: false, err });
    res.json({ success: true, niveaux: results });
  });
});

// -------- API pour récupérer les étudiants selon niveau --------
app.get('/api/etudiants/:id_niveau', (req, res) => {
  const id_niveau = req.params.id_niveau;
  db.query('SELECT * FROM etudiant WHERE id_niveau = ?', [id_niveau], (err, results) => {
    if (err) return res.json({ success: false, err });
    res.json({ success: true, etudiants: results });
  });
});

// -------- API pour récupérer les absences d'un étudiant (facultatif) --------
app.get('/api/absences/:id_etudiant', (req, res) => {
  const id_etudiant = req.params.id_etudiant;
  db.query('SELECT * FROM absence WHERE id_etudiant = ?', [id_etudiant], (err, results) => {
    if (err) return res.json({ success: false, err });
    res.json({ success: true, absences: results });
  });
});

// -------- API pour enregistrer plusieurs absences à la fois --------
app.post('/api/absence', (req, res) => {
  const { absences } = req.body; // on attend un tableau [{id_etudiant, id_emploi, motif, statut}, ...]
  if (!absences || !Array.isArray(absences) || absences.length === 0) {
    return res.json({ success: false, error: "Aucune absence à enregistrer." });
  }

  const values = absences.map(a => [a.id_etudiant, a.id_emploi, a.motif, a.statut]);
  const sql = 'INSERT INTO absence (id_etudiant, id_emploi, motif, statut) VALUES ?';

  db.query(sql, [values], (err, result) => {
    if (err) return res.json({ success: false, error: err.message });
    res.json({ success: true, message: 'Absences enregistrées !' });
  });
});
// Récupérer tous les départements
app.get("/api/departements", async (req, res) => {
  db.query("SELECT * FROM departement", (err, results) => {
    if(err) return res.json({ success:false, error: err });
    res.json({ success:true, departements: results });
  });
});

// Récupérer niveaux d'un département
app.get("/api/niveaux/:id_departement", async (req, res) => {
  const depId = req.params.id_departement;
  db.query("SELECT * FROM niveau WHERE id_departement = ?", [depId], (err, results) => {
    if(err) return res.json({ success:false, error: err });
    res.json({ success:true, niveaux: results });
  });
});

// Récupérer matières d'un niveau
app.get("/api/matieres/:id_niveau", async (req, res) => {
  const nivId = req.params.id_niveau;
  db.query("SELECT * FROM matiere WHERE id_niveau = ?", [nivId], (err, results) => {
    if(err) return res.json({ success:false, error: err });
    res.json({ success:true, matieres: results });
  });
});

// Récupérer étudiants d'une matière
app.get("/api/etudiants/matiere/:id_matiere", async (req, res) => {
  const matId = req.params.id_matiere;
  db.query("SELECT * FROM etudiant WHERE id_matiere = ?", [matId], (err, results) => {
    if(err) return res.json({ success:false, error: err });
    res.json({ success:true, etudiants: results });
  });
});

// Enregistrer les notes
app.post("/api/notes", async (req, res) => {
  const notes = req.body.notes; // [{id_etudiant, id_matiere, note}, ...]
  if(!Array.isArray(notes) || notes.length===0) return res.json({ success:false, error:"Aucune note fournie" });

  const values = notes.map(n => [n.id_etudiant, n.id_matiere, n.note, new Date()]);
  db.query("INSERT INTO note (id_etudiant,id_matiere,note,date_note) VALUES ?", [values], (err, result) => {
    if(err) return res.json({ success:false, error: err });
    res.json({ success:true, inserted: result.affectedRows });
  });
});

// -------------------- ROUTES ADMIN --------------------
app.get('/informatique-admin', protect('admin'), (req, res) => {
  res.sendFile(path.join(__dirname, 'views/informatique-admin.html'));
});
app.get('/genie-mecanique-admin', protect('admin'), (req, res) => {
  res.sendFile(path.join(__dirname, 'views/genie-mecanique-admin.html'));
});
app.get('/dashboard-admin', protect('admin'), (req, res) => {
  res.sendFile(path.join(__dirname, 'views/dashboard-admin.html'));
});


// -----------------------------
// ROUTE : LISTER DÉPARTEMENTS
// Ajouter un département (juste le nom)
app.post('/api/add-departement', protect('admin'), (req, res) => {
  const { nom } = req.body;

  if (!nom) {
    return res.status(400).json({ success: false, message: 'Le nom du département est requis' });
  }

  const sql = 'INSERT INTO Departement (nom) VALUES (?)';
  db.query(sql, [nom], (err, result) => {
    if (err) {
      console.error(err);
      return res.status(500).json({ success: false, message: 'Erreur serveur lors de l’ajout du département' });
    }

    res.json({ success: true, id: result.insertId, message: 'Département ajouté avec succès !' });
  });
});

// Récupérer tous les départements
app.get('/api/departements', protect('admin'), (req, res) => {
  const sql = 'SELECT id, nom FROM Departement';
  db.query(sql, (err, results) => {
    if (err) return res.status(500).json({ success: false, message: err.message });
    res.json(results);
  });
});
// Supprimer un département par son id
app.delete('/api/delete-departement/:id', protect('admin'), (req, res) => {
  const id = req.params.id;

  const sql = 'DELETE FROM Departement WHERE id = ?';
  db.query(sql, [id], (err, result) => {
    if (err) {
      console.error(err);
      return res.status(500).json({ success: false, message: 'Erreur serveur lors de la suppression du département' });
    }

    if (result.affectedRows === 0) {
      return res.status(404).json({ success: false, message: 'Département non trouvé' });
    }

    res.json({ success: true, message: 'Département supprimé avec succès !' });
  });
});
// Modifier un département par son id
app.put('/api/update-departement/:id', protect('admin'), (req, res) => {
  const id = req.params.id;
  const { nom } = req.body;

  if (!nom) {
    return res.status(400).json({ success: false, message: 'Le nom du département est requis' });
  }

  const sql = 'UPDATE Departement SET nom = ? WHERE id = ?';
  db.query(sql, [nom, id], (err, result) => {
    if (err) {
      console.error(err);
      return res.status(500).json({ success: false, message: 'Erreur serveur lors de la modification du département' });
    }

    if (result.affectedRows === 0) {
      return res.status(404).json({ success: false, message: 'Département non trouvé' });
    }

    res.json({ success: true, message: 'Département modifié avec succès !' });
  });
});
// -------------------- DÉPARTEMENTS / SPÉCIALITÉS / ÉTUDIANTS --------------------
app.get('/api/departements', (req, res) => {
  db.query('SELECT id, nom FROM Departement', (err, results) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json(results);
  });
});

app.get('/api/specialites/:depId', (req, res) => {
  db.query('SELECT id, nom FROM Specialite WHERE id_departement = ?', [req.params.depId], (err, results) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json(results);
  });
});

app.get('/api/etudiants-specialite/:specId', (req, res) => {
  db.query(`
    SELECT u.id, u.nom, u.prenom
    FROM Utilisateur u
    JOIN Etudiant e ON e.id_utilisateur = u.id
    WHERE e.id_specialite = ?
  `, [req.params.specId], (err, results) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json(results);
  });
});
/// -------------------- ROUTES ÉTUDIANTS  mecanique --------------------

// Liste étudiants Mécanique
app.get('/api/etudiants/mecanique', protect('admin'), (req, res) => {
  const sql = `
    SELECT u.id, u.nom, u.prenom, u.email, u.login
    FROM Utilisateur u
    WHERE role = 'etudiant' AND id_departement = 2
  `;
  db.query(sql, (err, results) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json(results);
  });
});

// Ajouter un étudiant
app.post('/api/add-etudiant', protect('admin'), (req, res) => {
  const { nom, prenom, email, login, mdp_hash, id_specialite } = req.body;
  if (!nom || !prenom || !email || !login || !mdp_hash || !id_specialite) {
    return res.status(400).json({ error: 'Tous les champs sont obligatoires' });
  }
  const id_departement = 2; // Mécanique
  const sqlUser = `
    INSERT INTO Utilisateur (nom, prenom, email, login, mdp_hash, role, id_departement)
    VALUES (?, ?, ?, ?, ?, 'etudiant', ?)
  `;
  db.query(sqlUser, [nom, prenom, email, login, mdp_hash, id_departement], (err, result) => {
    if (err) return res.status(500).json({ error: err.message });
    const id_utilisateur = result.insertId;
    const sqlEtudiant = `INSERT INTO Etudiant (id_utilisateur, id_specialite) VALUES (?, ?)`;
    db.query(sqlEtudiant, [id_utilisateur, id_specialite], (err2) => {
      if (err2) return res.status(500).json({ error: err2.message });
      res.json({ success: true });
    });
  });
});

// Supprimer un étudiant
app.delete('/api/etudiants/:id', protect('admin'), (req, res) => {
  const id = req.params.id;

  const sql = `DELETE FROM Utilisateur WHERE id = ? AND role = 'etudiant'`;

  db.query(sql, [id], (err) => {
    if (err) return res.status(500).json({ error: err.message });

    res.json({ success: true, message: "Étudiant supprimé avec succès" });
  });
});


// Ajouter un enseignant
app.post('/api/add-enseignant', protect('admin'), (req, res) => {
  const { nom, prenom, email, login, mdp_hash } = req.body;
  if (!nom || !prenom || !email || !login || !mdp_hash) {
    return res.status(400).json({ error: 'Tous les champs sont obligatoires' });
  }

  const id_departement = 2; // Génie Mécanique

  const sql = `
    INSERT INTO Utilisateur (nom, prenom, email, login, mdp_hash, role, id_departement)
    VALUES (?, ?, ?, ?, ?, 'enseignant', ?)
  `;

  db.query(sql, [nom, prenom, email, login, mdp_hash, id_departement], (err, result) => {
    if (err) {
      console.error('Erreur SQL:', err);
      if (err.code === 'ER_DUP_ENTRY') {
        return res.status(409).json({ error: 'Email ou login déjà utilisé' });
      }
      return res.status(500).json({ error: 'Erreur base de données' });
    }
    res.status(201).json({ success: true, id_utilisateur: result.insertId });
  });
});
app.delete('/api/enseignant/:id', protect('admin'), (req, res) => {
  const id = req.params.id;

  const sql = 'DELETE FROM utilisateur WHERE id = ? AND role = "enseignant"';
  db.query(sql, [id], (err, result) => {
    if (err) return res.status(500).json({ error: err.message });

    if (result.affectedRows === 0) {
      return res.status(404).json({ error: 'Enseignant introuvable' });
    }

    res.json({ success: true, message: 'Enseignant supprimé' });
  });
});


// Récupérer la liste des enseignants du département Mécanique
app.get('/api/enseignants/mecanique', protect('admin'), (req, res) => {
  const id_departement = 2; // Mécanique
  const sql = `
    SELECT id, nom, prenom, email, login
    FROM Utilisateur
    WHERE role = 'enseignant' AND id_departement = ?
  `;
  db.query(sql, [id_departement], (err, results) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json(results);
  });
});

/// =========================
//  Routes Chefs (table Utilisateur)
// =========================

// Récupérer les chefs du département Informatique
app.get('/api/chefs', protect('admin'), (req, res) => {
  const sql = `
    SELECT id, nom, prenom, email, login
    FROM Utilisateur
    WHERE role = 'chef' AND id_departement = 1
  `;

  db.query(sql, (err, results) => {
    if (err) return res.status(500).json({ success: false, message: err.message });
    res.json(results);
  });
});


// Ajouter chef dans le département Informatique
app.post('/api/add-chef', protect('admin'), (req, res) => {
  const { nom, prenom, email, login, mdp } = req.body;

  if (!nom || !prenom || !email || !login || !mdp) {
    return res.status(400).json({
      success: false,
      message: "Tous les champs sont obligatoires"
    });
  }

  const sql = `
    INSERT INTO Utilisateur (nom, prenom, email, login, mdp_hash, role, id_departement)
    VALUES (?, ?, ?, ?, ?, 'chef', 1)
  `;

  db.query(sql, [nom, prenom, email, login, mdp], (err, result) => {
    if (err) {
      return res.status(500).json({
        success: false,
        message: err.message
      });
    }

    res.status(201).json({
      success: true,
      message: "Chef ajouté avec succès",
      id: result.insertId
    });
  });
});


// Supprimer chef du département Informatique
app.delete('/api/delete-chef/:id', protect('admin'), (req, res) => {

  const sql = `
    DELETE FROM Utilisateur
    WHERE id = ? AND role = 'chef' AND id_departement = 1
  `;

  db.query(sql, [req.params.id], (err, result) => {
    if (err) return res.status(500).json({ success: false, message: err.message });

    if (result.affectedRows === 0) {
      return res.status(404).json({ success: false, message: 'Chef non trouvé' });
    }

    res.json({ success: true, message: 'Chef supprimé avec succès' });
  });
});


// ------------------------
// GET toutes les salles
// ------------------------
app.get('/api/salles', (req, res) => {
  const sql = "SELECT * FROM salle";
  db.query(sql, (err, result) => {
    if (err) return res.status(500).json({ message: "Impossible de récupérer les salles" });
    res.json(result);
  });
});

// ------------------------
// GET salles par département
// ------------------------
app.get('/api/salles/departement/:id_departement', (req, res) => {
  const id_dept = req.params.id_departement;
  const sql = "SELECT * FROM salle WHERE id_departement = ?";

  db.query(sql, [id_dept], (err, result) => {
    if (err) return res.status(500).json({ message: "Impossible de récupérer les salles" });
    res.json(result);
  });
});

// ===============================
// POST Ajouter une salle
// ===============================
app.post('/api/salles/add', (req, res) => {
  const { code, type, capacite, id_departement } = req.body;

  // Vérification
  if (!code || !type || !capacite || !id_departement) {
    return res.status(400).json({ message: "Tous les champs sont obligatoires" });
  }

  const sql = `
    INSERT INTO salle (code, type, capacite, id_departement)
    VALUES (?, ?, ?, ?)
  `;

  db.query(sql, [code, type, capacite, id_departement], (err, result) => {
    if (err) {
      console.error("Erreur SQL POST /api/salles/add :", err);
      return res.status(500).json({ message: "Impossible d’ajouter la salle" });
    }

    res.status(201).json({
      message: "Salle ajoutée avec succès",
      id: result.insertId,
      code,
      type,
      capacite,
      id_departement
    });
  });
});

// ===============================
// PUT Modifier une salle
// ===============================
app.put('/api/salles/:id', (req, res) => {
  const { code, type, capacite, id_departement } = req.body;

  const sql = `
    UPDATE salle
    SET code = ?, type = ?, capacite = ?, id_departement = ?
    WHERE id = ?
  `;

  db.query(sql, [code, type, capacite, id_departement, req.params.id], (err, result) => {
    if (err) {
      console.error("Erreur SQL PUT /api/salles :", err);
      return res.status(500).json({ message: "Impossible de modifier la salle" });
    }

    if (result.affectedRows === 0) {
      return res.status(404).json({ message: "Salle non trouvée" });
    }

    res.json({ message: "Salle modifiée avec succès" });
  });
});

// ------------------------
// PUT modifier une salle
// ------------------------
app.put('/api/salles/:id', (req, res) => {
  const { code, type, capacite, id_departement } = req.body;
  const sql = "UPDATE salle SET code=?, type=?, capacite=?, id_departement=? WHERE id=?";
  db.query(sql, [code, type, capacite, id_departement, req.params.id], (err, result) => {
    if (err) return res.status(500).json({ message: "Impossible de modifier la salle" });
    if (result.affectedRows === 0) return res.status(404).json({ message: "Salle non trouvée" });
    res.json({ id: req.params.id, code, type, capacite, id_departement });
  });
});

// ------------------------
// DELETE supprimer une salle
// ------------------------
app.delete('/api/salles/:id', (req, res) => {
  const sql = "DELETE FROM salle WHERE id=?";
  db.query(sql, [req.params.id], (err, result) => {
    if (err) return res.status(500).json({ message: "Impossible de supprimer la salle" });
    if (result.affectedRows === 0) return res.status(404).json({ message: "Salle non trouvée" });
    res.json({ message: "Salle supprimée" });
  });
});
//evenement
/// ===========================
// GET: tous les événements
// ===========================

app.get('/api/evenements', (req, res) => {
  const sql = "SELECT * FROM evenement ORDER BY date ASC";
  db.query(sql, (err, results) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json(results);
  });
});

// Ajouter un événement
app.post('/api/add-evenement', (req, res) => {
  const { titre, type, date, description } = req.body;
  if (!titre || !type || !date) {
    return res.status(400).json({ error: "Tous les champs obligatoires" });
  }
  const sql = "INSERT INTO evenement (titre, type, date, description) VALUES (?, ?, ?, ?)";
  db.query(sql, [titre, type, date, description], (err, result) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json({ success: true, id: result.insertId });
  });
});
// ===============================
// SUPPRIMER UN ÉVÉNEMENT
// ===============================
app.delete('/api/delete-evenement/:id', protect('admin'), (req, res) => {
  const id = req.params.id;

  const sql = 'DELETE FROM evenement WHERE id = ?';
  db.query(sql, [id], (err, result) => {
    if (err) return res.status(500).json({ error: err.message });
    if (result.affectedRows === 0) return res.status(404).json({ error: 'Événement non trouvé' });
    res.json({ success: true, message: 'Événement supprimé avec succès' });
  });
});
// au lieu de router.get(...)
app.get('/api/specialites', (req, res) => {
  const id_departement = req.query.id_departement;
  if (!id_departement) return res.status(400).json({ error: 'id_departement manquant' });

  const sql = 'SELECT * FROM specialite WHERE id_departement = ?';
  db.query(sql, [id_departement], (err, results) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json(results);
  });
});

app.post('/api/add-specialite', (req, res) => {
  const { nom, id_departement } = req.body;
  if (!nom || !id_departement) return res.status(400).json({ error: 'Données manquantes' });

  const sql = 'INSERT INTO specialite (nom, id_departement) VALUES (?, ?)';
  db.query(sql, [nom, id_departement], (err, results) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json({ success: true, id: results.insertId });
  });
});

app.delete('/api/delete-specialite/:id', (req, res) => {
  const id = req.params.id;
  const sql = 'DELETE FROM specialite WHERE id = ?';
  db.query(sql, [id], (err, results) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json({ success: true });
  });
});
//niveau 
// -------------------- ROUTES NIVEAUX --------------------
// --- Route : spécialités par département ---
// Route pour récupérer les spécialités d’un département précis
// Route pour récupérer uniquement les spécialités du département Mécanique
app.get('/api/specialites', (req, res) => {
  const id_departement = 2; // fixe Mécanique

  const sql = 'SELECT * FROM specialite WHERE id_departement = ?';
  db.query(sql, [id_departement], (err, results) => {
    if (err) return res.status(500).json({ message: err.message });

    res.json(results); // renvoie uniquement les spécialités Mécanique
  });
});

// --- Route : récupérer tous les niveaux ---
app.get('/api/niveaux', (req, res) => {
  const sql = `
    SELECT n.id, n.nom, n.id_specialite, s.nom AS nom_specialite
    FROM niveau n
    LEFT JOIN specialite s ON n.id_specialite = s.id
  `;
  db.query(sql, (err, results) => {
    if (err) return res.status(500).json({ message: err.message });
    res.json(results);
  });
});

// --- Route : ajouter un niveau ---
app.post('/api/add-niveau', (req, res) => {
  const { nom, id_specialite } = req.body;
  if (!nom || !id_specialite) return res.status(400).json({ message: "Nom et spécialité requis" });

  const sql = 'INSERT INTO niveau (nom, id_specialite) VALUES (?, ?)';
  db.query(sql, [nom, id_specialite], (err, results) => {
    if (err) return res.status(500).json({ message: err.message });
    res.json({ success: true, id: results.insertId });
  });
});
/// -------------------- ROUTES ÉTUDIANTS  informatique --------------------

// -------------------- ROUTES ÉTUDIANTS --------------------

// Liste des étudiants du département Informatique (id_departement = 1)
app.get('/api/etudiants/informatique', protect('admin'), (req, res) => {
  const sql = `
    SELECT u.id, u.nom, u.prenom, u.email, u.login
    FROM Utilisateur u
    WHERE u.role = 'etudiant' AND u.id_departement = 1
  `;

  db.query(sql, (err, results) => {
    if (err) {
      console.error("Erreur SQL :", err);
      return res.status(500).json({ error: "Erreur chargement étudiants" });
    }
    res.json(results);
  });
});

// Ajouter un étudiant
app.post('/api/add-etudiant', protect('admin'), (req, res) => {
  const { nom, prenom, email, login, mdp_hash, id_specialite } = req.body;

  if (!nom || !prenom || !email || !login || !mdp_hash || !id_specialite) {
    return res.status(400).json({ error: 'Tous les champs sont obligatoires' });
  }

  const id_departement = 1; // Département Informatique

  const sqlUser = `
    INSERT INTO Utilisateur (nom, prenom, email, login, mdp_hash, role, id_departement)
    VALUES (?, ?, ?, ?, ?, 'etudiant', ?)
  `;

  db.query(sqlUser, [nom, prenom, email, login, mdp_hash, id_departement], (err, result) => {
    if (err) {
      console.error("Erreur insertion user :", err);
      return res.status(500).json({ error: err.message });
    }

    const id_utilisateur = result.insertId;

    const sqlEtudiant = `
      INSERT INTO Etudiant (id_utilisateur, id_specialite)
      VALUES (?, ?)
    `;

    db.query(sqlEtudiant, [id_utilisateur, id_specialite], (err2) => {
      if (err2) {
        console.error("Erreur insertion étudiant :", err2);
        return res.status(500).json({ error: err2.message });
      }

      res.json({ success: true, message: "Étudiant ajouté avec succès" });
    });
  });
});

// Supprimer un étudiant
app.delete('/api/etudiants/:id', protect('admin'), (req, res) => {
  const id = req.params.id;

  const sql = `
    DELETE FROM Utilisateur 
    WHERE id = ? AND role = 'etudiant'
  `;

  db.query(sql, [id], (err) => {
    if (err) {
      console.error("Erreur suppression :", err);
      return res.status(500).json({ error: err.message });
    }

    res.json({ success: true, message: "Étudiant supprimé avec succès" });
  });
});


/// -------------------- ROUTES enseignant informatique --------------------
// Ajouter un enseignant
app.post('/api/add-enseignant', protect('admin'), (req, res) => {
  const { nom, prenom, email, login, mdp_hash } = req.body;
  if (!nom || !prenom || !email || !login || !mdp_hash) {
    return res.status(400).json({ error: 'Tous les champs sont obligatoires' });
  }

  const id_departement = 1; // Département Informatique

  const sql = `
    INSERT INTO Utilisateur (nom, prenom, email, login, mdp_hash, role, id_departement)
    VALUES (?, ?, ?, ?, ?, 'enseignant', ?)
  `;

  db.query(sql, [nom, prenom, email, login, mdp_hash, id_departement], (err, result) => {
    if (err) {
      console.error('Erreur SQL:', err);
      if (err.code === 'ER_DUP_ENTRY') {
        return res.status(409).json({ error: 'Email ou login déjà utilisé' });
      }
      return res.status(500).json({ error: 'Erreur base de données' });
    }
    res.status(201).json({ success: true, id_utilisateur: result.insertId });
  });
});

// Supprimer un enseignant
app.delete('/api/enseignant/:id', protect('admin'), (req, res) => {
  const id = req.params.id;

  const sql = 'DELETE FROM utilisateur WHERE id = ? AND role = "enseignant"';
  db.query(sql, [id], (err, result) => {
    if (err) return res.status(500).json({ error: err.message });

    if (result.affectedRows === 0) {
      return res.status(404).json({ error: 'Enseignant introuvable' });
    }

    res.json({ success: true, message: 'Enseignant supprimé' });
  });
});

// Récupérer la liste des enseignants du département Informatique
app.get('/api/enseignants/informatique', protect('admin'), (req, res) => {
  const id_departement = 1; // Informatique
  const sql = `
    SELECT id, nom, prenom, email, login
    FROM Utilisateur
    WHERE role = 'enseignant' AND id_departement = ?
  `;
  db.query(sql, [id_departement], (err, results) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json(results);
  });
});
// -------------------- LANCEMENT SERVEUR --------------------
const PORT = 3000;
app.listen(PORT, () => console.log(`🚀 Serveur démarré sur http://localhost:${PORT}`));
