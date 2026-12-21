
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { pool } from '../config/database.js';

// Validation rules for signup
const signupSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
  name: z.string().trim().min(1),
});

// Validation rules for login
const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

// Generate JWT token
const generateToken = (user) => {
  return jwt.sign(
    {
      userId: user.id,
      role: user.role,
    },
    process.env.JWT_SECRET,
    { expiresIn: '7d' }
  );
};

// SIGNUP
export const signup = async (req, res) => {
  try {
    const validation = signupSchema.safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        message: 'Invalid signup details',
        errors: validation.error.flatten(),
      });
    }

    const { email, password, name } = validation.data;
    const normalizedEmail = email.trim().toLowerCase();

    // Hash password before storing it
    const passwordHash = await bcrypt.hash(password, 12);

    const result = await pool.query(
      `INSERT INTO users (email, password_hash, name)
       VALUES ($1, $2, $3)
       RETURNING id, email, name, role`,
      [normalizedEmail, passwordHash, name]
    );

    const user = result.rows[0];
    const token = generateToken(user);

    return res.status(201).json({
      message: 'Account created successfully',
      token,
      user,
    });

  } catch (error) {
    if (error.code === '23505') {
      return res.status(409).json({
        message: 'Email already registered',
      });
    }

    console.error('Signup error:', error.message);

    return res.status(500).json({
      message: 'Internal server error',
    });
  }
};

// LOGIN
export const login = async (req, res) => {
  try {
    const validation = loginSchema.safeParse(req.body);

    if (!validation.success) {
      return res.status(400).json({
        message: 'Invalid login details',
      });
    }

    const { email, password } = validation.data;
    const normalizedEmail = email.trim().toLowerCase();

    const result = await pool.query(
      `SELECT id, email, name, role, password_hash
       FROM users
       WHERE email = $1`,
      [normalizedEmail]
    );

    const user = result.rows[0];

    // Use the same response for unknown email and wrong password
    if (!user) {
      return res.status(401).json({
        message: 'Invalid email or password',
      });
    }

    const passwordMatches = await bcrypt.compare(
      password,
      user.password_hash
    );

    if (!passwordMatches) {
      return res.status(401).json({
        message: 'Invalid email or password',
      });
    }

    const token = generateToken(user);

    return res.status(200).json({
      message: 'Login successful',
      token,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
      },
    });

  } catch (error) {
    console.error('Login error:', error.message);

    return res.status(500).json({
      message: 'Internal server error',
    });
  }
};
