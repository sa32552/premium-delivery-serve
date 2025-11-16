const express = require('express');
const http = require('http');
const socketIo = require('socket.io');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const cors = require('cors');
const sqlite3 = require('sqlite3').verbose();

const app = express();
const server = http.createServer(app);
const io = socketIo(server, {
  cors: {
    origin: "*",
    methods: ["GET", "POST"]
  }
});

// Middleware
app.use(cors());
app.use(express.json());

// Base de données SQLite
const db = new sqlite3.Database(':memory:');

// Initialisation de la base
db.serialize(() => {
  // Table utilisateurs
  db.run(`CREATE TABLE users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT UNIQUE,
    password TEXT,
    name TEXT,
    type TEXT,
    boutiqueName TEXT,
    phone TEXT,
    createdAt DATETIME DEFAULT CURRENT_TIMESTAMP
  )`);

  // Table formulaires
  db.run(`CREATE TABLE formulaires (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    boutiqueId INTEGER,
    boutiqueName TEXT,
    clientName TEXT,
    produit TEXT,
    prix TEXT,
    heureLivraison TEXT,
    localisation TEXT,
    status TEXT DEFAULT 'en_attente',
    livreurId INTEGER,
    livreurName TEXT,
    createdAt DATETIME DEFAULT CURRENT_TIMESTAMP
  )`);

  // Table messages
  db.run(`CREATE TABLE messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    fromId INTEGER,
    toId INTEGER,
    content TEXT,
    type TEXT,
    timestamp DATETIME DEFAULT CURRENT_TIMESTAMP
  )`);

  // Créer l'admin et livreurs par défaut
  const hashedAdminPassword = bcrypt.hashSync('admin123', 10);
  db.run("INSERT OR IGNORE INTO users (email, password, name, type) VALUES (?, ?, ?, 'admin')", 
    ['admin@premium.com', hashedAdminPassword, 'Admin Principal']);

  const hashedLivreurPassword = bcrypt.hashSync('livreur123', 10);
  const livreurs = [
    ['livreur1@premium.com', hashedLivreurPassword, 'Jean Dupont', 'livreur'],
    ['livreur2@premium.com', hashedLivreurPassword, 'Marie Martin', 'livreur']
  ];
  
  livreurs.forEach(livreur => {
    db.run("INSERT OR IGNORE INTO users (email, password, name, type) VALUES (?, ?, ?, ?)", livreur);
  });

  console.log('✅ Base de données initialisée');
});

// ==================== ROUTES ====================

// Test serveur
app.get('/', (req, res) => {
  res.json({ 
    message: '🚀 Serveur Premium Delivery ACTIF!',
    status: 'En ligne',
    database: 'SQLite intégrée',
    timestamp: new Date().toISOString()
  });
});

// Test utilisateurs
app.get('/api/test', (req, res) => {
  db.all("SELECT id, email, name, type FROM users", (err, rows) => {
    if (err) {
      return res.status(500).json({ error: err.message });
    }
    res.json({ 
      message: 'Test réussi',
      users: rows,
      total: rows.length
    });
  });
});

// CONNEXION
app.post('/api/login', (req, res) => {
  const { email, password } = req.body;
  
  console.log('🔐 Tentative connexion:', email);
  
  if (!email || !password) {
    return res.status(400).json({ error: 'Email et mot de passe requis' });
  }

  db.get("SELECT * FROM users WHERE email = ?", [email], (err, user) => {
    if (err) {
      console.error('❌ Erreur DB:', err);
      return res.status(500).json({ error: 'Erreur base de données' });
    }
    
    if (!user) {
      return res.status(400).json({ error: 'Utilisateur non trouvé' });
    }

    const validPassword = bcrypt.compareSync(password, user.password);
    if (!validPassword) {
      return res.status(400).json({ error: 'Mot de passe incorrect' });
    }

    const token = jwt.sign({ 
      userId: user.id, 
      type: user.type 
    }, 'secret_premium_delivery_2024');

    const response = {
      message: 'Connexion réussie',
      token: token,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        type: user.type,
        boutiqueName: user.boutiqueName || ''
      }
    };
    
    console.log('✅ Connexion réussie:', user.email);
    res.json(response);
  });
});

// INSCRIPTION BOUTIQUE
app.post('/api/register-boutique', (req, res) => {
  const { email, password, name, boutiqueName, phone } = req.body;
  
  if (!email || !password || !name || !boutiqueName) {
    return res.status(400).json({ error: 'Tous les champs sont requis' });
  }

  db.get("SELECT id FROM users WHERE email = ?", [email], (err, row) => {
    if (row) {
      return res.status(400).json({ error: 'Email déjà utilisé' });
    }

    const hashedPassword = bcrypt.hashSync(password, 10);
    
    db.run("INSERT INTO users (email, password, name, boutiqueName, phone, type) VALUES (?, ?, ?, ?, ?, 'boutique')",
      [email, hashedPassword, name, boutiqueName, phone],
      function(err) {
        if (err) {
          return res.status(500).json({ error: err.message });
        }

        const token = jwt.sign({ userId: this.lastID, type: 'boutique' }, 'secret_premium_delivery_2024');
        
        res.json({
          message: 'Boutique inscrite avec succès',
          token: token,
          user: {
            id: this.lastID,
            email: email,
            name: name,
            boutiqueName: boutiqueName,
            type: 'boutique'
          }
        });
      }
    );
  });
});

// LISTE BOUTIQUES
app.get('/api/boutiques', (req, res) => {
  db.all("SELECT * FROM users WHERE type = 'boutique'", (err, rows) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json(rows);
  });
});

// LISTE LIVREURS
app.get('/api/livreurs', (req, res) => {
  db.all("SELECT * FROM users WHERE type = 'livreur'", (err, rows) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json(rows);
  });
});

// NOUVEAU FORMULAIRE
app.post('/api/formulaire', (req, res) => {
  const { boutiqueId, clientName, produit, prix, heureLivraison, localisation } = req.body;
  
  db.get("SELECT boutiqueName FROM users WHERE id = ?", [boutiqueId], (err, boutique) => {
    if (err || !boutique) {
      return res.status(400).json({ error: 'Boutique non trouvée' });
    }

    db.run(`INSERT INTO formulaires (boutiqueId, boutiqueName, clientName, produit, prix, heureLivraison, localisation) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [boutiqueId, boutique.boutiqueName, clientName, produit, prix, heureLivraison, localisation],
      function(err) {
        if (err) {
          return res.status(500).json({ error: err.message });
        }

        const formulaire = {
          id: this.lastID,
          boutiqueId,
          boutiqueName: boutique.boutiqueName,
          clientName,
          produit,
          prix,
          heureLivraison,
          localisation,
          status: 'en_attente',
          createdAt: new Date()
        };

        io.emit('new_formulaire', formulaire);
        res.json({ message: 'Formulaire envoyé avec succès', formulaire });
      }
    );
  });
});

// ASSIGNER LIVREUR
app.post('/api/assign-livreur', (req, res) => {
  const { formulaireId, livreurId } = req.body;
  
  db.get("SELECT name FROM users WHERE id = ?", [livreurId], (err, livreur) => {
    if (err || !livreur) {
      return res.status(400).json({ error: 'Livreur non trouvé' });
    }

    db.run("UPDATE formulaires SET livreurId = ?, livreurName = ?, status = 'assigné' WHERE id = ?",
      [livreurId, livreur.name, formulaireId],
      function(err) {
        if (err) {
          return res.status(500).json({ error: err.message });
        }

        db.get("SELECT * FROM formulaires WHERE id = ?", [formulaireId], (err, formulaire) => {
          io.emit('formulaire_assigné', formulaire);
          res.json({ message: 'Livreur assigné avec succès', formulaire });
        });
      }
    );
  });
});

// FORMULAIRES ADMIN
app.get('/api/formulaires/admin', (req, res) => {
  db.all("SELECT * FROM formulaires ORDER BY createdAt DESC", (err, rows) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json(rows);
  });
});

// FORMULAIRES BOUTIQUE
app.get('/api/formulaires/boutique/:boutiqueId', (req, res) => {
  db.all("SELECT * FROM formulaires WHERE boutiqueId = ? ORDER BY createdAt DESC", 
    [req.params.boutiqueId], (err, rows) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json(rows);
  });
});

// FORMULAIRES LIVREUR
app.get('/api/formulaires/livreur/:livreurId', (req, res) => {
  db.all("SELECT * FROM formulaires WHERE livreurId = ? ORDER BY createdAt DESC", 
    [req.params.livreurId], (err, rows) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json(rows);
  });
});

// MISE À JOUR STATUT
app.post('/api/update-status', (req, res) => {
  const { formulaireId, status } = req.body;
  
  db.run("UPDATE formulaires SET status = ? WHERE id = ?", [status, formulaireId], function(err) {
    if (err) {
      return res.status(500).json({ error: err.message });
    }

    db.get("SELECT * FROM formulaires WHERE id = ?", [formulaireId], (err, formulaire) => {
      io.emit('status_updated', formulaire);
      res.json({ message: 'Statut mis à jour', formulaire });
    });
  });
});

// ENVOYER MESSAGE
app.post('/api/messages', (req, res) => {
  const { from, to, content, type } = req.body;
  
  db.run("INSERT INTO messages (fromId, toId, content, type) VALUES (?, ?, ?, ?)",
    [from, to, content, type],
    function(err) {
      if (err) {
        return res.status(500).json({ error: err.message });
      }

      const message = {
        id: this.lastID,
        from,
        to,
        content,
        type,
        timestamp: new Date()
      };

      io.emit('new_message', message);
      res.json({ message: 'Message envoyé', data: message });
    }
  );
});

// RÉCUPÉRER MESSAGES
app.get('/api/messages/:user1/:user2', (req, res) => {
  const { user1, user2 } = req.params;
  
  db.all(`SELECT * FROM messages 
    WHERE (fromId = ? AND toId = ?) OR (fromId = ? AND toId = ?) 
    ORDER BY timestamp ASC`,
    [user1, user2, user2, user1], (err, rows) => {
    if (err) return res.status(500).json({ error: err.message });
    res.json(rows);
  });
});

// ==================== WEBSOCKET ====================
io.on('connection', (socket) => {
  console.log('👤 Client connecté:', socket.id);
  
  socket.on('join_user', (userId) => {
    socket.join(userId);
    console.log(`📍 Utilisateur ${userId} rejoint sa room`);
  });
  
  socket.on('send_message', (data) => {
    const { from, to, content, type } = data;
    
    db.run("INSERT INTO messages (fromId, toId, content, type) VALUES (?, ?, ?, ?)",
      [from, to, content, type],
      function(err) {
        if (!err) {
          const message = {
            id: this.lastID,
            from,
            to,
            content,
            type,
            timestamp: new Date()
          };
          io.emit('new_message', message);
        }
      }
    );
  });
  
  socket.on('disconnect', () => {
    console.log('❌ Client déconnecté:', socket.id);
  });
});

// ==================== DÉMARRAGE ====================
const PORT = process.env.PORT || 5000;
server.listen(PORT, () => {
  console.log(`🚀 Serveur Premium Delivery DÉMARRÉ!`);
  console.log(`📍 Port: ${PORT}`);
  console.log(`🌐 URL: Votre-URL-Railway.railway.app`);
  console.log(`📧 Test: http://localhost:${PORT}/api/test`);
});