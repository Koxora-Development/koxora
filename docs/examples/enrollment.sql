-- Forward references and a many-to-many relationship.
CREATE TABLE enrollment (
  campus_id INTEGER NOT NULL,
  student_id INTEGER NOT NULL,
  course_id INTEGER NOT NULL,
  enrolled_at DATE,
  PRIMARY KEY (campus_id, student_id, course_id),
  FOREIGN KEY (campus_id, student_id) REFERENCES "Student record" (campus_id, student_id),
  FOREIGN KEY (course_id) REFERENCES course (id)
);
CREATE TABLE "Student record" (
  campus_id INTEGER,
  student_id INTEGER,
  email VARCHAR(120) NOT NULL UNIQUE,
  PRIMARY KEY (campus_id, student_id)
);
CREATE TABLE course (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  fee DECIMAL(8, 2)
);
