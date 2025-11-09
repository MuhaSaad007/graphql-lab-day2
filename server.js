const express = require("express");
const { ApolloServer, gql } = require("apollo-server-express");
const mongoose = require("mongoose");
require("dotenv").config();
const jwt = require("jsonwebtoken");

const User = require("./models/User");
const Student = require("./models/Student");
const Course = require("./models/Course");

// in-memory enrollments map for relations (optional if you want)
// const enrollments = {};

const typeDefs = gql`
  type User { id: ID!, email: String! }
  type AuthPayload { token: String!, user: User! }

  type Student {
    id: ID!
    name: String!
    email: String!
    age: Int!
    major: String
    courses: [Course!]!
    coursesCount: Int!
  }

  type Course {
    id: ID!
    title: String!
    code: String!
    credits: Int!
    instructor: String!
    students: [Student!]!
    studentsCount: Int!
  }

  input StudentUpdateInput { name: String, email: String, age: Int, major: String }
  input CourseUpdateInput { title: String, code: String, credits: Int, instructor: String }
  input ListOptions { limit: Int, offset: Int, sortBy: String, sortOrder: String }
  input StudentFilter { major: String, nameContains: String, emailContains: String, minAge: Int, maxAge: Int }
  input CourseFilter { codePrefix: String, titleContains: String, instructor: String, minCredits: Int, maxCredits: Int }

  type Query {
    getAllStudents(filter: StudentFilter, options: ListOptions): [Student!]!
    getStudent(id: ID!): Student
    getAllCourses(filter: CourseFilter, options: ListOptions): [Course!]!
    getCourse(id: ID!): Course
  }

  type Mutation {
    signup(email: String!, password: String!): AuthPayload!
    login(email: String!, password: String!): AuthPayload!

    addStudent(name: String!, email: String!, age: Int!, major: String): Student!
    updateStudent(id: ID!, input: StudentUpdateInput!): Student!
    deleteStudent(id: ID!): Boolean!

    addCourse(title: String!, code: String!, credits: Int!, instructor: String!): Course!
    updateCourse(id: ID!, input: CourseUpdateInput!): Course!
    deleteCourse(id: ID!): Boolean!

    enrollStudent(studentId: ID!, courseId: ID!): Student!
    unenrollStudent(studentId: ID!, courseId: ID!): Student!
  }
`;

const resolvers = {
  Query: {
    getAllStudents: async (_, { filter, options }) => {
      let query = {};
      if (filter) {
        if (filter.major) query.major = filter.major;
        if (filter.nameContains) query.name = { $regex: filter.nameContains, $options: "i" };
        if (filter.emailContains) query.email = { $regex: filter.emailContains, $options: "i" };
        if (filter.minAge) query.age = { ...query.age, $gte: filter.minAge };
        if (filter.maxAge) query.age = { ...query.age, $lte: filter.maxAge };
      }
      let studentsQuery = Student.find(query).populate("courses");
      // Sorting
      if (options?.sortBy) {
        const sortOrder = options.sortOrder === "DESC" ? -1 : 1;
        studentsQuery = studentsQuery.sort({ [options.sortBy]: sortOrder });
      }
      // Pagination
      const limit = Math.min(options?.limit || 10, 50);
      const offset = options?.offset || 0;
      studentsQuery = studentsQuery.skip(offset).limit(limit);
      return await studentsQuery;
    },

    getStudent: async (_, { id }) => await Student.findById(id).populate("courses"),

    getAllCourses: async (_, { filter, options }) => {
      let query = {};
      if (filter) {
        if (filter.codePrefix) query.code = { $regex: "^" + filter.codePrefix, $options: "i" };
        if (filter.titleContains) query.title = { $regex: filter.titleContains, $options: "i" };
        if (filter.instructor) query.instructor = { $regex: filter.instructor, $options: "i" };
        if (filter.minCredits) query.credits = { ...query.credits, $gte: filter.minCredits };
        if (filter.maxCredits) query.credits = { ...query.credits, $lte: filter.maxCredits };
      }
      let coursesQuery = Course.find(query).populate("students");
      if (options?.sortBy) {
        const sortOrder = options.sortOrder === "DESC" ? -1 : 1;
        coursesQuery = coursesQuery.sort({ [options.sortBy]: sortOrder });
      }
      const limit = Math.min(options?.limit || 10, 50);
      const offset = options?.offset || 0;
      coursesQuery = coursesQuery.skip(offset).limit(limit);
      return await coursesQuery;
    },

    getCourse: async (_, { id }) => await Course.findById(id).populate("students"),
  },

  Mutation: {
    signup: async (_, { email, password }) => {
      const exists = await User.findOne({ email: email.toLowerCase() });
      if (exists) throw new Error("Email already exists");
      const user = await User.create({ email: email.toLowerCase(), password });
      const token = jwt.sign({ userId: user._id }, process.env.JWT_SECRET);
      return { token, user };
    },

    login: async (_, { email, password }) => {
      const user = await User.findOne({ email: email.toLowerCase() });
      if (!user || user.password !== password) throw new Error("Invalid credentials");
      const token = jwt.sign({ userId: user._id }, process.env.JWT_SECRET);
      return { token, user };
    },

    addStudent: async (_, args, { user }) => {
      if (!user) throw new Error("UNAUTHENTICATED");
      const student = await Student.create(args);
      return await student.populate("courses");
    },

    updateStudent: async (_, { id, input }, { user }) => {
      if (!user) throw new Error("UNAUTHENTICATED");
      const student = await Student.findByIdAndUpdate(id, input, { new: true }).populate("courses");
      return student;
    },

    deleteStudent: async (_, { id }, { user }) => {
      if (!user) throw new Error("UNAUTHENTICATED");
      const student = await Student.findByIdAndDelete(id);
      if (!student) return false;
      await Course.updateMany({ students: student._id }, { $pull: { students: student._id } });
      return true;
    },

    addCourse: async (_, args, { user }) => {
      if (!user) throw new Error("UNAUTHENTICATED");
      const course = await Course.create(args);
      return await course.populate("students");
    },

    updateCourse: async (_, { id, input }, { user }) => {
      if (!user) throw new Error("UNAUTHENTICATED");
      const course = await Course.findByIdAndUpdate(id, input, { new: true }).populate("students");
      return course;
    },

    deleteCourse: async (_, { id }, { user }) => {
      if (!user) throw new Error("UNAUTHENTICATED");
      const course = await Course.findByIdAndDelete(id);
      if (!course) return false;
      await Student.updateMany({ courses: course._id }, { $pull: { courses: course._id } });
      return true;
    },

    enrollStudent: async (_, { studentId, courseId }, { user }) => {
      if (!user) throw new Error("UNAUTHENTICATED");
      const student = await Student.findById(studentId);
      const course = await Course.findById(courseId);
      if (!student || !course) throw new Error("Invalid IDs");

      if (!student.courses.includes(course._id)) student.courses.push(course._id);
      if (!course.students.includes(student._id)) course.students.push(student._id);

      await student.save();
      await course.save();
      return student.populate("courses");
    },

    unenrollStudent: async (_, { studentId, courseId }, { user }) => {
      if (!user) throw new Error("UNAUTHENTICATED");
      const student = await Student.findById(studentId);
      const course = await Course.findById(courseId);
      if (!student || !course) throw new Error("Invalid IDs");

      student.courses.pull(course._id);
      course.students.pull(student._id);

      await student.save();
      await course.save();
      return student.populate("courses");
    },
  },

  Student: {
    coursesCount: (parent) => parent.courses.length,
  },

  Course: {
    studentsCount: (parent) => parent.students.length,
  },
};

async function start() {
  const app = express();
  const MONGO_URI = process.env.MONGO_URI;
  await mongoose.connect(MONGO_URI);
  console.log("Connected to MongoDB");

  const server = new ApolloServer({
    typeDefs,
    resolvers,
    context: ({ req }) => {
      const token = req.headers.authorization?.split(" ")[1];
      if (!token) return { user: null };
      try {
        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        return { user: { id: decoded.userId } };
      } catch {
        return { user: null };
      }
    },
  });

  await server.start();
  server.applyMiddleware({ app, path: "/graphql" });

  app.listen(4000, () => {
    console.log("Up and running at http://localhost:4000/graphql");
  });
}

start();
