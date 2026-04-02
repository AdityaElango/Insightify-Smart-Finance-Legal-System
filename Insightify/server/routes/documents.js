const router = require('express').Router();
const Document = require('../models/Document');
const multer = require('multer');
const path = require('path');

// JWT verification middleware (import from auth.js)
const jwt = require('jsonwebtoken');

const verifyToken = (req, res, next) => {
  const token = req.headers.authorization?.split(' ')[1];
  
  if (!token) {
    return res.status(401).json({ message: 'No token provided' });
  }

  try {
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    req.userId = decoded.userId;
    next();
  } catch (error) {
    res.status(401).json({ message: 'Invalid token' });
  }
};

// Configure multer for file uploads
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, 'uploads/');
  },
  filename: (req, file, cb) => {
    cb(null, Date.now() + '-' + file.originalname);
  }
});

const upload = multer({ 
  storage: storage,
  limits: { fileSize: 10 * 1024 * 1024 }, // 10MB max
  fileFilter: (req, file, cb) => {
    const allowedTypes = ['application/pdf', 'image/jpeg', 'image/jpg', 'image/png'];
    if (allowedTypes.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Invalid file type. Only PDF and images are allowed.'));
    }
  }
});

// GET /api/documents - Get all user documents (for Dashboard)
router.get('/documents', verifyToken, async (req, res) => {
  try {
    const userId = req.userId;

    const documents = await Document.find({ userId })
      .sort({ uploadDate: -1 })
      .select('name type uploadDate status category riskLevel hasAnomaly createdAt filePath fileSize');

    const formatted = documents.map(doc => ({
      _id: doc._id,
      filename: doc.name,
      documentType: doc.type.toLowerCase() === 'contract' ? 'contract' : 'receipt',
      createdAt: doc.uploadDate || doc.createdAt,
      riskReport: {
        level: doc.riskLevel || 'Low',
        score: doc.riskLevel === 'High' ? 75 : doc.riskLevel === 'Medium' ? 50 : 25,
        details: doc.hasAnomaly ? 'Document flagged for review' : 'No issues detected'
      },
      status: doc.status,
      rawText: '',
      summary: doc.hasAnomaly ? 'Requires attention' : 'Verified successfully'
    }));

    res.json({
      success: true,
      data: {
        documents: formatted,
        count: formatted.length
      }
    });
  } catch (error) {
    console.error('Error fetching documents:', error);
    res.status(500).json({ 
      success: false,
      message: 'Failed to fetch documents' 
    });
  }
});

// GET /api/dashboard/metrics - Get dashboard metrics
router.get('/dashboard/metrics', verifyToken, async (req, res) => {
  try {
    const userId = req.userId;

    // Count documents by category
    const financeCount = await Document.countDocuments({ userId, category: 'Finance' });
    const legalCount = await Document.countDocuments({ userId, category: 'Legal' });
    const anomalyCount = await Document.countDocuments({ userId, hasAnomaly: true });
    const highRiskCount = await Document.countDocuments({ userId, riskLevel: 'High' });

    res.json({
      anomalies: anomalyCount,
      riskClauses: highRiskCount,
      financeDocs: financeCount,
      legalContracts: legalCount
    });
  } catch (error) {
    console.error('Error fetching metrics:', error);
    res.status(500).json({ message: 'Failed to fetch metrics' });
  }
});

// GET /api/dashboard/monthly-stats - Get monthly document statistics
router.get('/dashboard/monthly-stats', verifyToken, async (req, res) => {
  try {
    const userId = req.userId;
    const currentYear = new Date().getFullYear();

    const monthlyStats = await Document.aggregate([
      {
        $match: {
          userId: new mongoose.Types.ObjectId(userId),
          uploadDate: {
            $gte: new Date(currentYear, 0, 1),
            $lt: new Date(currentYear + 1, 0, 1)
          }
        }
      },
      {
        $group: {
          _id: { $month: '$uploadDate' },
          count: { $sum: 1 }
        }
      },
      {
        $sort: { _id: 1 }
      }
    ]);

    // Format to include all months
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const formattedStats = months.map((month, index) => {
      const stat = monthlyStats.find(s => s._id === index + 1);
      return {
        month,
        value: stat ? stat.count : 0,
        documents: stat ? stat.count : 0
      };
    });

    res.json(formattedStats);
  } catch (error) {
    console.error('Error fetching monthly stats:', error);
    res.status(500).json({ message: 'Failed to fetch monthly stats' });
  }
});

// GET /api/documents/recent - Get recent documents
router.get('/documents/recent', verifyToken, async (req, res) => {
  try {
    const userId = req.userId;
    const limit = parseInt(req.query.limit) || 10;

    const documents = await Document.find({ userId })
      .sort({ uploadDate: -1 })
      .limit(limit)
      .select('name type uploadDate status category');

    const formatted = documents.map(doc => ({
      id: doc._id,
      name: doc.name,
      type: doc.type,
      date: doc.uploadDate.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' }),
      status: doc.status,
      category: doc.category
    }));

    res.json(formatted);
  } catch (error) {
    console.error('Error fetching recent documents:', error);
    res.status(500).json({ message: 'Failed to fetch recent documents' });
  }
});

// GET /api/documents/:id - Get document details
router.get('/documents/:id', verifyToken, async (req, res) => {
  try {
    const userId = req.userId;
    const documentId = req.params.id;

    const document = await Document.findOne({ _id: documentId, userId });

    if (!document) {
      return res.status(404).json({ message: 'Document not found' });
    }

    res.json(document);
  } catch (error) {
    console.error('Error fetching document:', error);
    res.status(500).json({ message: 'Failed to fetch document' });
  }
});

// POST /api/documents/upload - Upload new document
router.post('/documents/upload', verifyToken, upload.single('document'), async (req, res) => {
  try {
    const userId = req.userId;
    const { documentType } = req.body;
    const file = req.file;

    if (!file) {
      return res.status(400).json({ 
        success: false,
        message: 'No file uploaded' 
      });
    }

    // Validate document type
    const validTypes = ['receipt', 'contract'];
    const docType = documentType && validTypes.includes(documentType.toLowerCase()) 
      ? documentType.toLowerCase() 
      : 'receipt';

    // Simulate document analysis (in real app, this would call AI/NLP service)
    const hasAnomaly = Math.random() > 0.7; // 30% chance of anomaly
    const riskLevel = hasAnomaly 
      ? (Math.random() > 0.5 ? 'High' : 'Medium') 
      : 'Low';

    const document = new Document({
      name: file.originalname,
      type: docType.charAt(0).toUpperCase() + docType.slice(1),
      category: docType === 'contract' ? 'Legal' : 'Finance',
      userId,
      filePath: file.path,
      fileSize: file.size,
      hasAnomaly,
      riskLevel,
      status: 'Processing'
    });

    await document.save();

    // Simulate processing delay (in production, this would be async job)
    setTimeout(async () => {
      try {
        const doc = await Document.findById(document._id);
        if (doc) {
          doc.status = hasAnomaly ? 'Flagged' : 'Verified';
          await doc.save();
        }
      } catch (err) {
        console.error('Error updating document status:', err);
      }
    }, 2000);

    res.status(201).json({
      success: true,
      message: 'Document uploaded successfully',
      data: {
        document: {
          _id: document._id,
          filename: document.name,
          documentType: docType,
          riskLevel: document.riskLevel,
          status: document.status,
          createdAt: document.uploadDate
        }
      }
    });
  } catch (error) {
    console.error('Error uploading document:', error);
    res.status(500).json({ 
      success: false,
      message: 'Failed to upload document' 
    });
  }
});

// GET /api/documents/filter - Filter documents by category
router.get('/documents/filter', verifyToken, async (req, res) => {
  try {
    const userId = req.userId;
    const { category, type, status } = req.query;

    const filter = { userId };
    if (category) filter.category = category;
    if (type) filter.type = type;
    if (status) filter.status = status;

    const documents = await Document.find(filter)
      .sort({ uploadDate: -1 })
      .select('name type uploadDate status category hasAnomaly riskLevel');

    res.json(documents);
  } catch (error) {
    console.error('Error filtering documents:', error);
    res.status(500).json({ message: 'Failed to filter documents' });
  }
});

// Import mongoose for ObjectId
const mongoose = require('mongoose');

module.exports = router;
